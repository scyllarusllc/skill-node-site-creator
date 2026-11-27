// Google sign-in (authorization code + PKCE) with server-side sessions. Only hashes of tokens are stored.
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

export const hash = (value) => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('base64url');
export const SESSION_COOKIE = '@@SLUG@@_session';
const OAUTH_COOKIE = '@@SLUG@@_oauth';

export const cookie = (req, name) =>
  (req.headers.cookie || '').split(';').map((x) => x.trim()).find((x) => x.startsWith(name + '='))?.slice(name.length + 1) || '';

export function setCookie(res, name, value, maxAge, origin) {
  const previous = res.getHeader('Set-Cookie') || [];
  res.setHeader('Set-Cookie', [...previous, `${name}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${origin.startsWith('https:') ? '; Secure' : ''}`]);
}
/** Only same-site paths made of safe characters; anything else becomes "/". Stops open redirects after login. */
export const safeNext = (value) => (typeof value === 'string' && /^\/(?!\/)[A-Za-z0-9/_-]{0,120}$/.test(value) ? value : '/');

export function createAuth(db, origin, google) {
  const enabled = Boolean(google.clientId && google.clientSecret);
  const redirectUri = origin + '/auth/google/callback';
  let starts = [];
  const redirect = (res, location) => { res.writeHead(303, { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); res.end(); };
  return {
    enabled,
    user: (req) => db.session(hash(cookie(req, SESSION_COOKIE))),
    logout(req, res) { db.endSession(hash(cookie(req, SESSION_COOKIE))); setCookie(res, SESSION_COOKIE, '', 0, origin); },
    async handle(req, res, url) {
      if (!['/auth/google', '/auth/google/callback'].includes(url.pathname)) return false;
      if (req.method !== 'GET') { res.writeHead(405); res.end(); return true; }
      const fail = (path = '/') => { setCookie(res, OAUTH_COOKIE, '', 0, origin); redirect(res, path + '?auth=failed'); };
      if (!enabled) { fail(); return true; }
      if (url.pathname === '/auth/google') {
        const now = Date.now(); starts = starts.filter((t) => t > now - 60000);
        if (starts.length >= 120) { res.writeHead(429, { 'Retry-After': '60' }); res.end('Please try again shortly.'); return true; }
        starts.push(now);
        const state = token(), verifier = token(), next = safeNext(url.searchParams.get('next'));
        db.startOAuth(hash(state), verifier, next);
        setCookie(res, OAUTH_COOKIE, state, 600, origin);
        const target = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        target.search = new URLSearchParams({ client_id: google.clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email', state,
          code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account' }).toString();
        redirect(res, target.href); return true;
      }
      const state = url.searchParams.get('state') || '', expected = cookie(req, OAUTH_COOKIE);
      if (!/^[A-Za-z0-9_-]{43}$/.test(state) || state.length !== expected.length || !timingSafeEqual(Buffer.from(state), Buffer.from(expected))) { fail(); return true; }
      const pending = db.takeOAuth(hash(state));
      if (!pending) { fail(); return true; }
      const code = url.searchParams.get('code');
      if (!code || code.length > 2048) { fail(pending.next); return true; }
      try {
        const reply = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
          body: new URLSearchParams({ code, client_id: google.clientId, client_secret: google.clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: pending.verifier }) });
        if (!reply.ok) throw new Error('token');
        const { access_token: access } = await reply.json();
        if (typeof access !== 'string') throw new Error('token');
        const profileReply = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${access}` }, redirect: 'error', signal: AbortSignal.timeout(10000) });
        if (!profileReply.ok) throw new Error('profile');
        const profile = await profileReply.json();
        if (typeof profile.sub !== 'string' || !profile.sub || profile.email_verified !== true || !/^\S+@\S+\.\S+$/.test(profile.email || '') || profile.email.length > 254) throw new Error('identity');
        const user = db.googleUser(profile.sub, profile.email);
        const session = token();
        db.endSession(hash(cookie(req, SESSION_COOKIE)));   // Fresh session on every login (no fixation).
        db.createSession(hash(session), user.id);
        setCookie(res, SESSION_COOKIE, session, 30 * 86400, origin);
        setCookie(res, OAUTH_COOKIE, '', 0, origin);
        redirect(res, pending.next);
      } catch { fail(pending.next); }
      return true;
    },
  };
}
