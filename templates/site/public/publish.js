// Publish / edit form. Order matters: keep a reference to the form BEFORE any await (event.currentTarget is null afterwards),
// disable the button while saving, keep the user's input if the request fails, reuse one id per draft so a retry cannot duplicate.
import { api, el, home } from './common.js';
import { validateSubmission, MAX_PHOTOS, MAX_PHOTO_BYTES, PHOTO_TYPES } from './submission.js';

const form = document.querySelector('#publish-form'), status = document.querySelector('#form-status'), previews = document.querySelector('#previews');
const files = [], kept = [];   // new File objects, and URLs of existing photos to keep
const editId = new URLSearchParams(location.search).get('edit');
const draftId = editId || crypto.randomUUID();
const say = (text, ok = false) => { status.textContent = text; status.dataset.kind = ok ? 'ok' : 'error'; };

function drawPreviews() {
  previews.replaceChildren(...kept.map((url, i) => thumb(url, () => { kept.splice(i, 1); drawPreviews(); })),
    ...files.map((file, i) => thumb(URL.createObjectURL(file), () => { files.splice(i, 1); drawPreviews(); })));
}
function thumb(src, remove) {
  const box = el('div', '', 'preview'), img = el('img'); img.src = src; img.alt = '';
  const button = el('button', '×'); button.type = 'button'; button.setAttribute('aria-label', 'Remove photo'); button.addEventListener('click', remove);
  box.append(img, button); return box;
}
document.querySelector('#photos').addEventListener('change', async (event) => {
  for (const file of event.target.files) {
    if (!PHOTO_TYPES.includes(file.type) || file.size > MAX_PHOTO_BYTES) { say(`${file.name}: JPG, PNG or WebP up to 5 MB.`); continue; }
    try { const bitmap = await createImageBitmap(file); const pixels = bitmap.width * bitmap.height; bitmap.close(); if (pixels > 25_000_000) throw new Error(); }
    catch { say(`${file.name}: cannot read this image.`); continue; }
    if (kept.length + files.length < MAX_PHOTOS) files.push(file);
  }
  event.target.value = ''; drawPreviews();
});

if (editId) {
  try {
    const { item } = await api('/api/listings/' + encodeURIComponent(editId));
    for (const key of ['title', 'description', 'contact', 'expires']) form.elements[key].value = item[key];
    form.elements.price.value = (item.priceCents / 100).toFixed(2);
    kept.push(...item.images); drawPreviews();
  } catch { say('Could not load this listing.'); }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submitted = event.currentTarget, button = submitted.querySelector('button[type=submit]');
  const values = Object.fromEntries(new FormData(submitted));
  const draft = { id: draftId, ...values, keepImages: kept };
  const { errors } = validateSubmission(draft);
  if (Object.keys(errors).length) { say('Please check: ' + Object.keys(errors).join(', ')); return; }
  const body = new FormData(); body.set('listing', JSON.stringify(draft)); for (const file of files) body.append('photo', file);
  button.disabled = true; say('Saving…', true);
  try {
    const { item } = await api(editId ? '/api/listings/' + encodeURIComponent(editId) : '/api/listings', { method: editId ? 'PUT' : 'POST', body });
    say('Saved.', true); location.href = item.publicPath + (home === '/' ? '' : '?lang=zh');
  } catch (error) {
    if (error.status === 401) location.href = '/auth/google?next=' + encodeURIComponent(location.pathname);
    else say(error.status === 400 && error.body?.fields ? 'Please check: ' + Object.keys(error.body.fields).join(', ') : 'Could not save. Your input is kept; try again.');
  } finally { button.disabled = false; }
});
