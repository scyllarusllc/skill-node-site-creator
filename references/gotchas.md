# Gotchas (each one cost time in Saipan Finds or in the scaffold)

- **`event.currentTarget` is null after an `await`.** An async submit handler that resets the form after `await fetch(...)` threw *after* the listing was saved, so the user
  saw no success message. Keep `const form = event.currentTarget` first, disable the button while saving, keep input on failure.
- **Strict CSP blocks `blob:` image previews** (`img-src 'self' data:`): the photo preview silently stays empty. The scaffold allows `img-src blob:`.
  Found by running the publish page in a real browser, not by curl.
- **Inline `<script type="importmap">` is inline script.** Under `script-src 'self'` it is dropped. Use a dynamic `import()` of the per-language module.
- **`node:sqlite` is experimental** (prints `ExperimentalWarning`; needs Node >= 22.13 without flags). A systemd unit that starts an old Node fails at import.
- **sharp optional binaries**: `npm ci --omit=optional` or copying `node_modules` between architectures leaves sharp without its native part.
- **Orphan files**: files are written before the DB commit; a crash in between leaves unreferenced files. They are invisible; clean them in a maintenance window.
- **Replay vs conflict**: the same id with identical content from the same user is a *retry* (200); anything else with an existing id is 409. Without the fingerprint
  a slow network plus an impatient double click creates duplicates.
- **In-memory limits and caches reset on restart** (automation rate limit, upload grants, thumbnails, previews). Fine for one process.
- **Hard-coded identifiers**: Saipan Finds validates the R2 admin form against literal account/bucket/URL strings in `server.mjs`. Do not copy; use environment variables.
- **A listing link must never expose the owner's email.** Publisher display name and icon are separate profile fields.
- **Social previews are cached by the platform.** Changing the share image URL (`?v=`) helps; actual crawling and ad approval are outside your control.
- **Test servers on a shared host**: never `pkill -f "node server.mjs"`; production sites run the same command. Stop by the PID that owns your test port.
- **No test files by the user's rule**: the original project has `node:test` and Playwright suites; the scaffold deliberately has none. Verify with real requests
  (curl) and a browser run, and say exactly what was and was not exercised. Real Google sign-in cannot be run in automation: seed a user and a hashed session
  in the database to exercise the signed-in paths, and state that the OAuth round trip itself was not tested.
