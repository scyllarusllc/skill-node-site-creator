// Server-rendered public page for one listing (works without JavaScript, readable by crawlers and link previews)
// plus a 1200x630 share image generated with sharp.
import sharp from 'sharp';
import { money } from './public/submission.js';
import { CSP } from './http-utils.mjs';

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const previewVersion = (item) => Buffer.from([item.title, item.priceCents, item.expires, item.images[0] || ''].join('|')).toString('base64url').slice(0, 24);

export function renderPost(item, origin, locale = 'en') {
  const url = origin + item.publicPath, image = `${origin}${item.publicPath}/preview.jpg?v=${previewVersion(item)}`;
  const description = item.description.replace(/\s+/g, ' ').slice(0, 200);
  const ld = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Product', name: item.title, description, url,
    image: [image], offers: { '@type': 'Offer', price: (item.priceCents / 100).toFixed(2), priceCurrency: 'USD', url } }).replaceAll('<', '\\u003c');
  return `<!doctype html><html lang="${esc(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(item.title)}</title><meta name="description" content="${esc(description)}"><link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website"><meta property="og:title" content="${esc(item.title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(image)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><link rel="stylesheet" href="/style.css"><script type="application/ld+json">${ld}</script></head>
<body><main class="post"><a href="/">&larr; Back</a>${item.images[0] ? `<img src="${esc(item.images[0])}" alt="${esc(item.title)}">` : ''}
<h1>${esc(item.title)}</h1><p class="price">${esc(money(item.priceCents))}</p><p>${esc(item.description).replace(/\n/g, '<br>')}</p>
<p><strong>Contact:</strong> ${esc(item.contact)}</p><p class="muted">Valid until ${esc(item.expires)}</p></main></body></html>`;
}
export const postHeaders = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin', 'Content-Security-Policy': CSP.replace("script-src 'self'", "script-src 'none'") };

export async function renderPreview(item, photoBytes) {
  const card = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#f7f6f0"/>
<text x="64" y="300" font-family="sans-serif" font-size="56" font-weight="700" fill="#1f2937">${esc(item.title.slice(0, 40))}</text>
<text x="64" y="380" font-family="sans-serif" font-size="48" fill="#e7643f">${esc(money(item.priceCents))}</text></svg>`);
  let canvas = sharp(card);
  if (photoBytes) {
    const photo = await sharp(photoBytes).resize({ width: 520, height: 520, fit: 'cover' }).toBuffer();
    canvas = canvas.composite([{ input: photo, left: 640, top: 55 }]);
  }
  return canvas.jpeg({ quality: 86 }).toBuffer();
}
