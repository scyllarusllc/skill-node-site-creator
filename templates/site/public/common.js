// Small helpers shared by every page. DOM is always built with textContent, never innerHTML, so user text cannot become markup.
const language = document.documentElement.lang;
export const locale = language === 'zh-Hans' ? 'zh' : 'en';
export const home = locale === 'en' ? '/' : `/${locale}/`;
export const { t } = await import(`/i18n.${locale}.js`);
export { money } from './submission.js';

export function el(tag, text = '', className = '') {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
/** fetch wrapper: JSON in/out, cookies included, errors carry .status and .body ({error, fields}). */
export async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const isForm = body instanceof FormData;
  const response = await fetch(path, { method, credentials: 'same-origin', headers: { Accept: 'application/json', ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'request_failed'), { status: response.status, body: data });
  return data;
}
export function card(item, { owner = false, onDelete } = {}) {
  const link = el('a', '', 'card');
  link.href = item.publicPath + (locale === 'en' ? '' : `?lang=${locale}`);
  if (item.thumb) { const img = el('img'); img.src = item.thumb; img.alt = ''; img.loading = 'lazy'; img.width = 480; img.height = 480; link.append(img); }
  link.append(el('h2', item.title), el('p', new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(item.priceCents / 100), 'price'));
  if (!owner) return link;
  const wrap = el('div', '', 'owned'); wrap.append(link);
  const actions = el('div', '', 'actions');
  const edit = el('a', 'Edit'); edit.href = `${home}publish?edit=${encodeURIComponent(item.id)}`;
  const remove = el('button', 'Delete'); remove.type = 'button'; remove.addEventListener('click', () => onDelete?.(item));
  actions.append(edit, remove); wrap.append(actions); return wrap;
}
