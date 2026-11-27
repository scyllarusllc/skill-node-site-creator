import { api, card } from './common.js';
const cards = document.querySelector('#cards'), status = document.querySelector('#status');
async function load() {
  try {
    const items = await api('/api/my/listings');
    cards.replaceChildren(...items.map((item) => card(item, { owner: true, onDelete: async (it) => {
      if (!confirm('Delete this listing?')) return;
      await api('/api/listings/' + encodeURIComponent(it.id), { method: 'DELETE' }); load();
    } })));
    status.textContent = items.length ? '' : 'You have not posted anything yet.';
  } catch (error) {
    if (error.status === 401) location.href = '/auth/google?next=' + encodeURIComponent(location.pathname);
    else status.textContent = 'Could not load your posts.';
  }
}
load();
