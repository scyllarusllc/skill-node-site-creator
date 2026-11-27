import { api, el, card, t } from './common.js';
const cards = document.querySelector('#cards'), status = document.querySelector('#status'), search = document.querySelector('#search');
let items = [];
function render() {
  const query = search.value.trim().toLowerCase();
  const shown = items.filter((i) => !query || `${i.title} ${i.description}`.toLowerCase().includes(query));
  cards.replaceChildren(...shown.map((item) => card(item)));
  status.textContent = shown.length ? '' : (items.length ? '' : 'No listings yet.');
}
try { items = (await api('/api/listings')).filter((i) => i.expires >= new Date().toISOString().slice(0, 10)); render(); }
catch { status.textContent = 'Could not load listings.'; }
search.addEventListener('input', render);
void t; void el;
