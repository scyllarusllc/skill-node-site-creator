# Optional modules (not wired into the scaffold)

* `r2-media.mjs` - Cloudflare R2 (S3 API) photo storage with **browser direct upload**: the server hands out 10-minute presigned PUT URLs
  into `staging/<userId>/`, then `verify()` downloads the staged object, re-runs `normalizePhoto()`, and `promote()` copies the clean
  WebP to `photos/`. Needs `npm i @aws-sdk/client-s3 @aws-sdk/s3-request-presigner`. Names starting `r2-` are remote, everything else
  is local, so a site can migrate gradually. See `references/photos.md` for the wiring in `server.mjs` and the browser side.
* `config-store.mjs` - secrets that an admin types into a web page (for example R2 keys), stored AES-256-GCM encrypted next to the
  database with a random key file (mode 0600). Environment variables should still win over the stored copy.

Never hard-code account IDs, bucket names or public URLs in the server; read them from the environment or the encrypted store.
