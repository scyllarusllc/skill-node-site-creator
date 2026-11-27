# Authentication and security

## Google sign-in (`auth.mjs`)

1. `GET /auth/google?next=/publish`: create `state` and a PKCE `verifier` (32 random bytes each, base64url). Store `sha256(state)`, the verifier and the
   *validated* `next` in `oauth_states` (10-minute expiry, one-time), put `state` in an HttpOnly cookie, redirect to Google with
   `code_challenge = sha256(verifier)`, `scope=openid email`, `prompt=select_account`. Starts are limited to 120 per minute.
2. `GET /auth/google/callback`: `state` from the query must equal the cookie (`timingSafeEqual`), the row is consumed (`DELETE ... RETURNING`), then
   the code is exchanged server-side (10 s timeout, `redirect: 'error'`) and `userinfo` is read. Accept only `email_verified === true`, a sane email
   and a `sub`. Users are keyed by Google `sub`, the email is only a label that is refreshed on every login.
3. Create a new random session token, store only its SHA-256, end any previous session from the cookie (no session fixation), set the cookie
   `HttpOnly; SameSite=Lax; Path=/; Max-Age=30d; Secure` (Secure whenever `APP_ORIGIN` is https), consume the `oauth` cookie.
4. Every failure redirects to `<next>?auth=failed` and clears the state cookie; the reason is never shown to the browser.

`safeNext()` allows only `/` followed by letters, digits, `/`, `_`, `-` (no `//`, no scheme, no query), otherwise `/`. This is what prevents open redirects.

Google Cloud console: OAuth consent screen (set to **In production** or refresh tokens/consent will expire after 7 days in Testing, which does not
matter for sign-in only but matters if you later request API scopes), OAuth client type Web application, authorised redirect URI exactly
`<APP_ORIGIN>/auth/google/callback`, one URI per environment.

## CSRF

Cookies are `SameSite=Lax`, and every state-changing API route (everything after the GET routes in `handleApi`) first calls `sameOrigin()`: reject
`Sec-Fetch-Site: cross-site`, then compare `Origin` (or `Referer`) with the configured origin. Requests with neither header (curl, server-to-server) pass,
which is fine because they carry no ambient cookie authority from a victim's browser. The automation API does not use cookies at all.

## Authorisation

- Ownership is decided on the server from the session (`owner_id`), never from a field in the request.
- Edits take `keepImages` as URLs but only those the listing already owns are accepted; anything else is `400 invalid_photos`.
- Reads of private pages return `private, no-store`. Public listing JSON never includes owner email; contact details shown publicly are whatever the
  author chose to publish (rentals can hide email/WhatsApp from non-owners, see `withStatus` in the original).

## Headers and limits

- CSP `default-src 'self'; img-src 'self' data: blob:; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'`.
  The SSR post page uses `script-src 'none'` (it has no scripts; the JSON-LD block is data, not executable).
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` on pages, `Referrer-Policy: no-referrer` on OAuth redirects.
- Body limits: JSON 16 KiB, multipart `MAX_PHOTOS * 5 MiB + 64 KiB`; `Content-Length` is checked first and the stream is counted while reading.
- Rate limits are in memory (reset on restart): fine for one process; use a table or Caddy if you need persistence.
- Static file path: `path.resolve(root, '.' + page)` must start with `root + path.sep`.

## Markdown / user text

User text is plain text. If you let users write Markdown, use `markdown-it` with `html: false`, force `target=_blank rel="noopener noreferrer nofollow"`
on links and render images as escaped alt text (as `markdown.mjs` in Saipan Finds does).

## Profiles

Saipan Finds lets a user pick a display name and an icon (emoji or a <=256x256 PNG data URL, validated byte-by-byte: PNG signature, IHDR, dimensions,
size < 100 KB). Copy that validation if you add avatars; never accept SVG.
