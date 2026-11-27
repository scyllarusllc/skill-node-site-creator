# Architecture (as built in the scaffold)

```
server.mjs        routes: /auth/*, /api/*, /p/<id>[/preview.jpg], /media/<listing>/<file>, /sitemap.xml, /robots.txt, static pages
config.mjs        environment -> one config object (.env loaded with process.loadEnvFile)
db.mjs            schema as an array of migrations; returns a small object of prepared-statement helpers
auth.mjs          Google PKCE flow, session cookie, safeNext()
media.mjs         normalizePhoto() (sharp) and mediaStore() (private directory)
http-utils.mjs    sendJson, readBytes/readJson with size limits, sameOrigin, sendStatic (ETag, br/gzip, __ORIGIN__ substitution), CSP
post-page.mjs     SSR landing page + share image
public/*.js       ES modules: common.js (api, el, card), submission.js (shared rules), page scripts
scripts/          build-pages.mjs (templates -> public), migrate.mjs (backup + migrate + check)
```

## Request flow for a write

`POST /api/listings` -> `sameOrigin` -> session lookup -> multipart parse (size capped: photos x 5 MiB + 64 KiB) -> shared `validateSubmission`
-> ownership/keepImages checks -> fingerprint -> `creationState` (new / replay / conflict) -> decode photos -> write files -> `saveListing`
transaction (`BEGIN IMMEDIATE`) -> `flushMediaDeletes()` -> JSON. Any exception before commit removes the files just written; a crash
between "files written" and "commit" can leave unreferenced files (harmless, never shown): clean up later by comparing the directory with
`listing_images` in a maintenance window, never while uploads are in flight.

## Database rules

- `PRAGMA user_version` = number of applied migrations; the app refuses to open a database whose version is higher than it knows
  (prevents a downgrade from overwriting newer data).
- Migrations are additive and transactional. To change a column: add a new one, backfill in the same migration, stop reading the old one.
- WAL mode; one connection per process (node:sqlite is synchronous, so keep queries short and indexed).
- Public ids: 10 random base62 characters from `crypto.randomInt`, unique index, assigned inside the same transaction as the insert.
  Internal ids stay private to the owner; public URLs never reveal them or the owner's email.

## Static pages and the account state

HTML never contains per-user data. After load, `site-header.js` calls `/api/session` and unhides sign-in / my-posts / sign-out. Pages
that need a session (`/publish`, `/my/posts`) are served `Cache-Control: private, no-store`, `noindex`, and redirect to
`/auth/google?next=<path>` when the API answers 401.

## Optional automation API

`POST /api/automation/listings`: separate bearer token (`AUTOMATION_TOKEN`, compared by hashing both sides + `timingSafeEqual`), bound to
the existing account `AUTOMATION_EMAIL`, `X-Confirmed: true` required (the caller asserts a person approved this exact post),
`application/json` only, 20 requests/minute in memory. 503 when unconfigured, 401 bad token, 428 not confirmed, 415 wrong type, 429 rate
limited. It reuses `saveListing`, so validation, ownership and idempotency are identical to the web flow. Photos are not accepted.
