// @@NAME@@ - one Node process: static pages, JSON API, Google sign-in, photo storage, SQLite. No framework.
import http from 'node:http';
import path from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { config } from './config.mjs';
import { openDatabase } from './db.mjs';
import { createAuth, setCookie } from './auth.mjs';
import { mediaStore, preparePhoto } from './media.mjs';
import { validateSubmission, MAX_PHOTO_BYTES, MAX_PHOTOS } from './public/submission.js';
import { renderPost, renderPreview, previewVersion, postHeaders } from './post-page.mjs';
import { sendJson, sendText, sendStatic, readBytes, readJson, sameOrigin, lru } from './http-utils.mjs';

const { origin } = config;
const root = path.join(config.root, 'public');
const db = openDatabase(config.databaseFile);
const media = mediaStore(config.mediaDir);
const auth = createAuth(db, origin, config.google);
const isAdmin = (user) => Boolean(user && config.adminEmail && user.email.toLowerCase() === config.adminEmail);

// ---- photo cleanup: files are deleted after the database commit; failures are queued and retried every minute
let flushing = null;
function flushMediaDeletes() {
  return (flushing ||= (async () => {
    for (const name of db.pendingMediaDeletes()) {
      try { await media.remove(name); db.completeMediaDelete(name); }
      catch (error) { db.deferMediaDelete(name); console.error('Photo cleanup failed:', error.code || error.name); }
    }
  })().finally(() => { flushing = null; }));
}
setInterval(() => { void flushMediaDeletes(); }, 60_000).unref();
void flushMediaDeletes();

// ---- request helpers
const THUMB_WIDTHS = [480, 960], thumbs = new Map(), previews = new Map();
async function readListing(req) {
  if ((req.headers['content-type'] || '').startsWith('multipart/form-data')) {
    const bytes = await readBytes(req, MAX_PHOTOS * MAX_PHOTO_BYTES + 65536);
    try {
      const form = await new Request('http://localhost', { method: 'POST', headers: { 'Content-Type': req.headers['content-type'] }, body: bytes }).formData();
      const photos = form.getAll('photo');
      if (photos.length > MAX_PHOTOS || photos.some((p) => typeof p === 'string')) throw new Error();
      return { input: JSON.parse(form.get('listing')), photos };
    } catch { throw Object.assign(new Error('bad_upload'), { status: 400 }); }
  }
  return { input: await readJson(req), photos: [] };
}

/** Create or edit a listing. Order: validate -> decode photos -> write files -> one DB transaction -> clean up on failure. */
async function saveListing(req, res, user, id) {
  if (!user) return sendJson(res, 401, { error: 'login_required' });
  const editing = Boolean(id), existing = editing ? db.listingById(id, user.id) : null;
  if (editing && !existing) return sendJson(res, 404, { error: 'missing' });
  if (editing && !db.owns(id, user.id)) return sendJson(res, 403, { error: 'owner_required' });
  const { input, photos } = await readListing(req);
  const validation = validateSubmission(input);
  const itemId = id || input?.id;
  if (!/^[A-Za-z0-9-]{8,80}$/.test(itemId || '')) validation.errors.id = 'invalid';
  if (Object.keys(validation.errors).length) return sendJson(res, 400, { error: 'validation', fields: validation.errors });
  // Which existing photos stay: only ones this listing really has.
  const keep = editing && Array.isArray(input.keepImages) ? input.keepImages : [];
  if (keep.some((url) => !existing.images.includes(url)) || new Set(keep).size !== keep.length || keep.length + photos.length > MAX_PHOTOS)
    return sendJson(res, 400, { error: 'invalid_photos' });
  const item = { ...validation.item, id: itemId, created: existing?.created || new Date().toISOString() };
  const bytes = await Promise.all(photos.map(async (p) => Buffer.from(await p.arrayBuffer())));
  // The fingerprint makes a retried POST (same id, same content, same photos) return the saved listing instead of a duplicate.
  const fingerprint = bytes.reduce((h, b) => h.update(b), createHash('sha256').update(JSON.stringify(validation.item)).update(JSON.stringify(keep))).digest('hex');
  if (!editing) {
    const state = db.creationState(item.id, user.id, fingerprint);
    if (state === 'replay') return sendJson(res, 200, { item: db.listingById(item.id, user.id), replayed: true });
    if (state === 'conflict') return sendJson(res, 409, { error: 'duplicate_id' });
  }
  const written = []; let committed = false;
  try {
    const prepared = await Promise.all(photos.map((p) => preparePhoto(p)));
    for (const data of prepared) written.push(await media.write(data));
    const names = [...keep.map((url) => url.split('/').pop().split('?')[0]), ...written];
    const result = db.saveListing(item, user.id, fingerprint, names, editing);
    if (result.state !== 'saved') {
      for (const name of written) await media.remove(name).catch(() => db.enqueueMediaDelete(name));
      if (result.state === 'replay') return sendJson(res, 200, { item: db.listingById(item.id, user.id), replayed: true });
      return sendJson(res, result.state === 'forbidden' ? 403 : 409, { error: result.state === 'forbidden' ? 'owner_required' : 'duplicate_id' });
    }
    committed = true;
    await flushMediaDeletes();
    return sendJson(res, editing ? 200 : 201, { item: db.listingById(item.id, user.id) });
  } catch (error) {
    if (!committed) for (const name of written) await media.remove(name).catch(() => db.enqueueMediaDelete(name));
    throw error;
  }
}

// ---- optional machine-to-machine publishing (e.g. an AI assistant that has shown the post to a person and got a "yes")
const automationUser = (req) => {
  const match = /^Bearer ([A-Za-z0-9_-]{40,200})$/.exec(req.headers.authorization || '');
  if (!config.automationToken || !config.automationEmail || !match) return null;
  const supplied = createHash('sha256').update(match[1]).digest(), expected = createHash('sha256').update(config.automationToken).digest();
  return timingSafeEqual(supplied, expected) ? db.userByEmail(config.automationEmail) : null;
};
const automationWindow = new Map();

async function handleApi(req, res, pathname) {
  const user = auth.user(req);
  if (pathname === '/api/automation/listings') {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' }), true;
    const configured = Boolean(config.automationToken && config.automationEmail), publisher = automationUser(req);
    if (!publisher) return sendJson(res, configured ? 401 : 503, { error: configured ? 'unauthorized' : 'automation_not_configured' }), true;
    if (req.headers['x-confirmed'] !== 'true') return sendJson(res, 428, { error: 'explicit_confirmation_required' }), true;
    if ((req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() !== 'application/json') return sendJson(res, 415, { error: 'application_json_required' }), true;
    const now = Date.now(), window = automationWindow.get(publisher.id) || { since: now, count: 0 };
    if (now - window.since >= 60000) { window.since = now; window.count = 0; }
    if (window.count++ >= 20) return sendJson(res, 429, { error: 'rate_limited' }), true;
    automationWindow.set(publisher.id, window);
    await saveListing(req, res, publisher); return true;
  }
  if (req.method === 'GET' && pathname === '/api/session') return sendJson(res, 200, { user: user && { email: user.email, name: user.name }, google: auth.enabled, admin: isAdmin(user) }), true;
  if (req.method === 'GET' && pathname === '/api/listings') return sendJson(res, 200, db.listings(user?.id)), true;
  if (req.method === 'GET' && pathname === '/api/my/listings') return user ? (sendJson(res, 200, db.myListings(user.id)), true) : (sendJson(res, 401, { error: 'login_required' }), true);
  if (req.method === 'GET' && pathname.startsWith('/api/listings/')) {
    const item = db.listingById(pathname.slice('/api/listings/'.length), user?.id);
    return sendJson(res, item ? 200 : 404, item ? { item } : { error: 'missing' }), true;
  }
  if (!sameOrigin(req, origin)) return sendJson(res, 403, { error: 'origin' }), true;   // Everything below changes data.
  if (req.method === 'POST' && pathname === '/api/logout') { auth.logout(req, res); return sendJson(res, 200, { ok: true }), true; }
  if (req.method === 'POST' && pathname === '/api/listings') { await saveListing(req, res, user); return true; }
  if (req.method === 'PUT' && pathname.startsWith('/api/listings/')) { await saveListing(req, res, user, pathname.slice('/api/listings/'.length)); return true; }
  if (req.method === 'DELETE' && pathname.startsWith('/api/listings/')) {
    const id = pathname.slice('/api/listings/'.length);
    if (!user) return sendJson(res, 401, { error: 'login_required' }), true;
    if (!db.owns(id, user.id)) return sendJson(res, 403, { error: 'owner_required' }), true;
    db.remove(id); await flushMediaDeletes(); return sendJson(res, 200, { ok: true }), true;
  }
  return false;
}

const xml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const sitemap = () => {
  const home = config.locales.map((l) => origin + (l === 'en' ? '/' : `/${l}/`));
  const alternates = config.locales.map((l, i) => `<xhtml:link rel="alternate" hreflang="${l === 'zh' ? 'zh-Hans' : l}" href="${xml(home[i])}"/>`).join('');
  const urls = [...home.map((u) => `<url><loc>${xml(u)}</loc>${alternates}</url>`), ...db.sitemapEntries().map((p) => `<url><loc>${xml(origin + p)}</loc></url>`)];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join('')}</urlset>\n`;
};
const PRIVATE_PAGE = /^\/(?:zh\/)?(?:publish|my\/posts)\/?$/;

const server = http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (pathname.startsWith('/auth/')) { if (await auth.handle(req, res, new URL(req.url, origin))) return; res.writeHead(404); res.end(); return; }
    if (pathname.startsWith('/api/')) { if (!(await handleApi(req, res, pathname))) { res.writeHead(405); res.end(); } return; }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); res.end(); return; }

    const post = /^\/p\/([A-Za-z0-9]{10})(\/preview\.jpg)?$/.exec(pathname);
    if (pathname.startsWith('/p/')) {
      const item = post && db.listingByPublicId(post[1]);
      if (!item) { sendText(req, res, 'text/html; charset=utf-8', '<!doctype html><title>Not available</title><p>This listing is no longer available. <a href="/">Home</a>', 'no-store'); return; }
      if (post[2]) {
        const key = `${item.publicId}:${previewVersion(item)}`;
        let bytes = previews.get(key);
        if (!bytes) bytes = lru(previews, key, await renderPreview(item, item.images[0] ? await media.read(db.photos(item.id)[0]) : null), 32);
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': bytes.length, 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
        res.end(req.method === 'HEAD' ? undefined : bytes); return;
      }
      const lang = new URL(req.url, origin).searchParams.get('lang');
      res.writeHead(200, postHeaders); res.end(req.method === 'HEAD' ? undefined : renderPost(item, origin, config.locales.includes(lang) ? lang : 'en')); return;
    }
    if (pathname.startsWith('/media/')) {   // Only files the database says belong to that listing.
      const [, , id, filename] = pathname.split('/');
      if (!db.hasPhoto(id, filename)) { res.writeHead(404); res.end(); return; }
      const width = Number(new URL(req.url, origin).searchParams.get('w') || 0);
      let bytes = await media.read(filename);
      if (THUMB_WIDTHS.includes(width)) {
        const key = `${filename}:${width}`;
        bytes = thumbs.get(key) || lru(thumbs, key, await sharp(bytes).resize({ width, height: width, fit: 'cover', position: 'attention' }).webp({ quality: 78 }).toBuffer(), 300);
      }
      res.writeHead(200, { 'Content-Type': 'image/webp', 'Content-Length': bytes.length, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : bytes); return;
    }
    if (pathname === '/sitemap.xml') { sendText(req, res, 'application/xml; charset=utf-8', sitemap(), 'no-cache'); return; }
    if (pathname === '/robots.txt') { sendText(req, res, 'text/plain; charset=utf-8', `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /auth/\n\nSitemap: ${origin}/sitemap.xml\n`); return; }
    if (pathname === '/zh') { res.writeHead(308, { Location: '/zh/' }); res.end(); return; }
    const page = /^\/(?:zh\/)?(?:publish|my\/posts)\/?$/.test(pathname) ? pathname.replace(/\/$/, '') + '.html' : pathname.endsWith('/') ? pathname + 'index.html' : pathname;
    const target = path.resolve(root, '.' + page);
    if (!target.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    await sendStatic(req, res, target, origin, PRIVATE_PAGE.test(pathname));
  } catch (error) {
    if (error.status) return sendJson(res, error.status, { error: error.message });
    if (error instanceof URIError) return sendJson(res, 400, { error: 'invalid_url' });
    if (error.code === 'ENOENT') { res.writeHead(404); res.end('Not found'); return; }
    console.error('Request failed:', error.code || error.name, error.message);
    sendJson(res, 500, { error: 'server_error' });
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(config.port, '127.0.0.1', () => console.log(`@@NAME@@: http://127.0.0.1:${server.address().port}`));
}
export { server, db };
