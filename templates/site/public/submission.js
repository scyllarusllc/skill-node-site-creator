// Validation shared by the browser (instant feedback) and the server (the only copy that is trusted).
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PHOTOS = 5;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export const validDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
/** Money is text in, integer cents out. Never floats: "2.29" -> 229, "2.299" -> null. */
export const cents = (value) => {
  if (typeof value !== 'string' || !/^\d{1,7}(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
};
export const money = (value) => '$' + (Number(value) / 100).toFixed(2);
export const today = () => new Date().toISOString().slice(0, 10);

/** Returns {errors, item}. `errors` maps field -> reason code; the client turns codes into translated text. */
export function validateSubmission(input, now = today()) {
  const errors = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { errors: { form: 'invalid' } };
  const text = (key, max) => {
    const value = typeof input[key] === 'string' ? input[key].trim() : '';
    if (!value || value.length > max) errors[key] = 'required';
    return value;
  };
  const title = text('title', 70), description = text('description', 1500), contact = text('contact', 200);
  const priceCents = cents(String(input.price ?? ''));
  if (priceCents === null || priceCents <= 0) errors.price = 'price';
  if (!validDate(input.expires) || input.expires < now) errors.expires = 'expired';
  return { errors, item: { title, description, contact, priceCents, expires: input.expires } };
}
