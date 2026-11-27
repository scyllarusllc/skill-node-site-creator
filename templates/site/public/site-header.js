// Header behaviour on every page: year, sign-in state, sign-out, current language marker.
import { api, home } from './common.js';
document.querySelector('#year')?.replaceChildren(String(new Date().getFullYear()));
for (const link of document.querySelectorAll('.languages a')) if (link.lang === document.documentElement.lang) link.setAttribute('aria-current', 'page');
try {
  const { user, google } = await api('/api/session');
  document.querySelector('#sign-in').hidden = Boolean(user) || !google;
  document.querySelector('#sign-in').href = '/auth/google?next=' + encodeURIComponent(location.pathname);
  document.querySelector('#account-email').textContent = user?.email || '';
  document.querySelector('#my-posts-link').hidden = !user;
  const out = document.querySelector('#sign-out'); out.hidden = !user;
  out.addEventListener('click', async () => { await api('/api/logout', { method: 'POST' }); location.href = home; });
} catch { /* signed-out view is fine */ }
