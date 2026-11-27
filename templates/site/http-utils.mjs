import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync, brotliCompressSync, constants as zlib } from 'node:zlib';

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8' };
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.svg', '.txt', '.xml']);
// Same-origin only: nothing is loaded from a CDN, so nothing needs to be allowed.
export const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'";

export const lru = (cache, key, value, limit) => { if (cache.size >= limit) cache.delete(cache.keys().next().value); cache.set(key, value); return value; };

export function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(body));
}
export const sendText = (req, res, type, body, cache = 'public, max-age=3600') => {
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' });
  res.end(req.method === 'HEAD' ? undefined : body);
};

export async function readBytes(req, limit) {
  if (Number(req.headers['content-length']) > limit) throw Object.assign(new Error('too_large'), { status: 413 });
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('too_large'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
export async function readJson(req, limit = 16_384) {
  try { return JSON.parse((await readBytes(req, limit)).toString() || '{}'); }
  catch (error) { throw error.status ? error : Object.assign(new Error('bad_json'), { status: 400 }); }
}

/** CSRF defence for cookie-authenticated writes: the browser must say the request came from our own origin. */
export function sameOrigin(req, origin) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const from = req.headers.origin || req.headers.referer;
  if (!from) return true;
  try { return new URL(from).origin === origin; } catch { return false; }
}

const cache = new Map();
/** Static file with ETag, conditional GET and brotli/gzip. `__ORIGIN__` in HTML is replaced with the configured origin. */
export async function sendStatic(req, res, target, origin, privatePage = false) {
  const info = await stat(target), ext = path.extname(target);
  if (!info.isFile()) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
  const etag = `W/"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;
  const headers = { 'Content-Type': TYPES[ext] || 'application/octet-stream', ETag: etag, Vary: 'Accept-Encoding', 'X-Content-Type-Options': 'nosniff',
    'Cache-Control': privatePage ? 'private, no-store' : ext === '.html' ? 'no-cache' : 'public, max-age=300' };
  if (ext === '.html') { headers['Content-Security-Policy'] = CSP; headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'; }
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return; }
  const accepted = req.headers['accept-encoding'] || '';
  const encoding = COMPRESSIBLE.has(ext) && info.size > 512 ? (/\bbr\b/.test(accepted) ? 'br' : /\bgzip\b/.test(accepted) ? 'gzip' : '') : '';
  const key = `${target}|${etag}|${encoding}`;
  let body = cache.get(key);
  if (!body) {
    let data = await readFile(target);
    if (ext === '.html' && data.includes('__ORIGIN__')) data = Buffer.from(data.toString().replaceAll('__ORIGIN__', origin));
    body = encoding === 'br' ? brotliCompressSync(data, { params: { [zlib.BROTLI_PARAM_QUALITY]: 5 } }) : encoding === 'gzip' ? gzipSync(data) : data;
    lru(cache, key, body, 200);
  }
  if (encoding) headers['Content-Encoding'] = encoding;
  headers['Content-Length'] = body.length;
  res.writeHead(200, headers); res.end(req.method === 'HEAD' ? undefined : body);
}
