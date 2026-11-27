# Languages and SEO

## Build-time translation (`scripts/build-pages.mjs`)

- Source text in `templates/*.html` is **English**. `locales/ui.json` maps each English string to an array of translations; the array position is the
  language (zh = index 0 in the scaffold). Missing key = English shown, so a half-translated site still works.
- The build splits each HTML file into tags and text, translates text nodes and the attributes `aria-label`, `placeholder`, `content`, and leaves tags,
  scripts and URLs alone. A page therefore has to keep each translatable phrase in its own text node with the exact same wording as the key.
- Output: `public/<page>.html` (English, no prefix), `public/zh/<page>.html`, and per-language `public/i18n.<lang>.js` containing only that language's
  entries. Client scripts get `t()` by `await import('/i18n.<lang>.js')` where the language comes from `<html lang>`.
  (Saipan Finds uses an inline `<script type="importmap">` for this; that needs CSP `'unsafe-inline'` or a hash, so the scaffold uses a dynamic import.)
- URL scheme: English at `/`, other languages at `/zh/`, `/kr/`, ... Sub-pages follow (`/zh/publish`). `/zh` redirects to `/zh/` (308).
- Add a language: append to `LOCALES` in the build script and `locales` in `config.mjs`, add a header link, add `META[lang]`, add a column to `ui.json`.
  Japanese in Saipan Finds uses its own file (`jp.json`) with fallback to English; either layout works.
- User content is never translated; say so in the UI.

## Landing pages and crawlers

- Public listing URL `/p/<id>` renders on the server with real HTML (title, price, description, `link rel=canonical`, `og:*`, `twitter:card`,
  JSON-LD `Product`/`Offer`) and works with JavaScript disabled. Old `?listing=<id>` URLs redirect (308) to the new path keeping campaign parameters.
- `/sitemap.xml` lists the home pages with `xhtml:link rel=alternate hreflang` for every language and each non-expired listing; `/robots.txt`
  disallows `/api/`, `/auth/` and the private pages and points at the sitemap.
- Home page gets `<link rel=canonical>`, hreflang alternates plus `x-default`, and `og:*` generated per language by the build.
- Expired or not-yet-started listings stay readable with a clear status; do not advertise an active discount badge on expired ones.
- Dates: decide the business time zone once (Saipan Finds uses Pacific/Saipan, UTC+10, no DST) and use it for every "is this still valid"
  check on both client and server. The scaffold uses UTC dates; change `today()` in `submission.js` if you need local days.

## Photo guidance shown to users

Recommend 1600x1600 px square (at least 800x800), product centred with some margin; other aspect ratios are accepted and fitted. Show the selected
image's dimensions and size and give a non-blocking notice below 800 px.
