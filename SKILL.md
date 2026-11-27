---
name: node-site-creator
description: Create or extend a small community / listings website in the dependency-light Node.js stack learned from Saipan Finds - one Node 22+ process with built-in node:sqlite and no web framework, static pages generated per language (en/zh/...), vanilla-JS front end, Google-only sign-in (PKCE) with hashed sessions, validated photo uploads re-encoded with sharp (optional Cloudflare R2 direct upload), server-rendered public pages with Open Graph share images, sitemap/hreflang, strict same-origin CSP, systemd + Caddy deploy. Use when the user wants a classifieds / noticeboard / directory / user-posted-content site, a multilingual static-plus-API site on Node, photo upload handling, or an AI-assistant publishing API. For admin tools and dashboards on Python use website-creator instead.
---

# node-site-creator

Builds sites the way Saipan Finds (`~/github/saipanfinds`) is built, without its one-off details. `templates/site/` is a working
"listings board" (browse, search, publish with photos, edit, delete, my posts, public share pages, two languages) that was run end to
end: sign-in session, CSRF origin check, idempotent create, photo validation, thumbnails, share image, sitemap, automation API,
mobile layout in a real browser.

## When to choose this stack (and when not)

| Choose node-site-creator | Choose website-creator (FastAPI) |
|---|---|
| Anyone can sign in and post their own content | One administrator, internal tool or dashboard |
| Photos, public landing pages, link previews, SEO in several languages | Server-rendered admin pages, Tailwind design system |
| You want zero framework dependencies (only `sharp`) | You want Jinja2 templates and Python libraries |

## The stack

| Layer | Choice | Why |
|---|---|---|
| Runtime | Node >= 22.13, `node:http`, `node:sqlite` (WAL, numbered migrations via `PRAGMA user_version`) | One file database, no ORM, one dependency |
| Pages | `templates/*.html` + partials -> `scripts/build-pages.mjs` -> `public/<lang>/*.html` and `i18n.<lang>.js` | Static, fast, translated at build time; English text is the dictionary key |
| Front end | Vanilla ES modules, `el()` builds DOM with `textContent`, shared `submission.js` validates on both sides | No bundler, no framework, no XSS surface |
| Auth | Google OAuth code + PKCE, `state` cookie, sessions stored as SHA-256 hashes, fresh session on login | No passwords to store |
| Content safety | Shared validator, idempotent create (request fingerprint), ownership checks, same-origin check on writes | Retries never duplicate; strangers cannot edit |
| Photos | `sharp` decode -> rotate -> max 1600px -> WebP, EXIF dropped, private directory 0700/0600, thumbnails on demand | Never trust the client's MIME type or file name |
| Sharing | `/p/<10-char id>` SSR page + `preview.jpg` (1200x630) + JSON-LD + sitemap with hreflang | Crawlers and link previews need no JavaScript |
| Deploy | systemd unit (hardened) + Caddy `reverse_proxy` | Automatic HTTPS |

Details: `references/architecture.md`, `references/photos.md`, `references/auth-and-security.md`, `references/i18n-and-seo.md`,
`references/deploy.md`, `references/gotchas.md`.

## Workflow

1. **Clarify only what you cannot default**: display name, domain, languages (default `en` + `zh`; add more in
   `scripts/build-pages.mjs` `LOCALES` and `config.mjs`), what a "listing" contains (the scaffold has title, description, price,
   contact, expiry, photos), whether Google sign-in credentials exist yet. Pick the port yourself from `ss -ltn` (4180-4199).
2. **Scaffold**
   ```sh
   python3 ~/github/skill-node-site-creator/scripts/scaffold.py ~/github/<slug> --name "<Name>" --port <port> --domain <host> --install --git
   ```
   It refuses a non-empty target. `--install` runs `npm install` and `npm run build`.
3. **Configure** `.env` (`cp .env.example .env && chmod 600 .env`): `APP_ORIGIN` (https URL in production), `ADMIN_EMAIL`,
   `GOOGLE_CLIENT_ID/SECRET` (redirect URI `<origin>/auth/google/callback`). Without Google credentials the pages work but nobody can post.
4. **Adapt the content model in four places, in this order**: `public/submission.js` (rules), `db.mjs` (append a migration, never edit old
   ones), `server.mjs` `saveListing`, `public/publish.js` + `post-page.mjs`. Add UI text only in templates (English) and
   `locales/ui.json`; run `npm run build` after every template or dictionary change.
5. **Verify before saying it works** (the user's rule is no test files; use real requests): pages 200, unauthenticated write 401,
   write from a foreign Origin 403, create 201, identical retry 200, same id different content 409, fake image 400, other user's edit/delete
   403, XSS text escaped on `/p/<id>`, media file gone after delete, then one run through a mobile-size browser
   (Playwright in Docker works on hosts without browser libraries). Details in `references/gotchas.md`.
6. **Deploy** only when asked: `references/deploy.md`. Back up the database first (`node scripts/migrate.mjs /abs/path.sqlite`), validate
   Caddy before reload, curl the public URL.

## Non-negotiable conventions

- **No inline `<script>`, `style=`, `on*=`, no CDN.** CSP is same-origin. If you need `blob:` previews allow `img-src blob:` (done).
- **DOM from data with `textContent`** (`el(tag, text, cls)`); user text is never `innerHTML`. Server-rendered HTML escapes everything.
- **Validate on the server with the same module the browser uses**; the browser copy is only for quick feedback.
- **Money is integer cents**, parsed from strings with a strict regex; never floats.
- **Create endpoints are idempotent**: client generates the id once per draft, server stores a fingerprint of content+photos,
  replay returns 200, conflict 409. Save order: validate -> decode photos -> write files -> one DB transaction -> clean up on failure.
- **Files are deleted after the commit, through a retry queue** (`pending_media_deletes`), never inside the transaction.
- **Secrets only in `.env` / the encrypted config store**; never hard-code account IDs, buckets or tokens (Saipan Finds does this in one
  place; do not copy it). The automation API needs a separate bearer token, an explicit confirmation header, JSON only, and a rate limit.
- **Do not `pkill -f node ...` on a shared host**: other sites run the same binary. Stop a test server by the PID that owns its port.
