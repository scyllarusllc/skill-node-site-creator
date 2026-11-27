# Photos

## What the server does with every upload (`media.mjs`)

1. Declared type must be JPEG, PNG or WebP and the file 1 byte to 5 MiB. SVG, GIF, HEIC and anything else is rejected.
2. `sharp(input, {limitInputPixels: 25_000_000, failOn: 'warning'})` fully decodes the bytes; `metadata().format` must equal the declared
   type and `pages` must be <= 1 (no animation). A renamed text file or a decompression bomb fails here with `400 invalid_photo`.
3. `.rotate()` applies the EXIF orientation, then output is resized to fit 1600x1600 (never enlarged) and re-encoded as WebP q82. Re-encoding
   drops EXIF (GPS location, camera serial) because sharp does not copy metadata unless asked.
4. Stored as `<uuid>.webp` in `MEDIA_PATH` (default `storage/uploads`), directory 0700, files 0600, **outside `public/`**. Reading is allowed
   only for names matching `^[a-f0-9-]{36}\.webp$`, and `/media/<listingId>/<file>` only serves a file the database links to that listing.
   After a listing is edited or deleted the old URL returns 404 (browsers may keep a cached copy for up to the cache lifetime).

## Serving

`/media/...` is `Cache-Control: public, max-age=31536000, immutable` (names are random and never reused). `?w=480` or `?w=960` returns a cover
crop (`fit: 'cover', position: 'attention'`) at WebP q78, cached in an in-memory LRU of 300 entries. Any other `w` value returns the full image,
so nobody can make the server render arbitrary sizes.

## Browser side (`publish.js`)

- Check type, size and decoded pixel count with `createImageBitmap` before accepting a file; show previews with `URL.createObjectURL`
  (needs `img-src blob:` in the CSP); allow removing a photo; cap at `MAX_PHOTOS`.
- Send `FormData`: field `listing` (JSON) plus repeated `photo` files. Keep the form reference **before** the first `await`
  (`event.currentTarget` is null afterwards, which once threw after a successful save and hid the success message).
- Keep one id per draft so a retry after a timeout cannot create a second listing; on failure keep the user's input and photos.

## Optional: browser direct upload to Cloudflare R2 (`templates/optional/r2-media.mjs`)

Use when photos are large or many (rentals with 20 photos) and you do not want them through your server.

1. Browser resizes to <= 1600px WebP with a canvas (`canvas.toBlob(cb, 'image/webp', 0.82)`).
2. `POST /api/uploads/sign {count}` (signed-in, same-origin, rate-limited: 100 grants per user per hour) returns presigned PUT URLs for
   `staging/<userId>/r2-<uuid>.webp`, valid 10 minutes.
3. Browser `PUT`s each blob (XMLHttpRequest if you want progress), then submits the listing with `uploadedKeys: [...]` instead of files.
4. Server `verify(stagingKey, userId)`: key must match the user's own prefix, `HEAD` shows <= 5 MiB and `image/webp`, then it downloads the object
   and runs `normalizePhoto` again (the browser is not trusted). `promote()` writes the clean copy to `photos/`. Then the DB transaction runs.
5. A cleanup job deletes `staging/` objects older than 24 hours (run at start and hourly). The bucket needs a CORS rule allowing `PUT` from your
   origin with header `content-type`; `checkCors(origin)` verifies that with an OPTIONS request.
6. Names beginning `r2-` are remote and are redirected (`302`) or read from the bucket; other names stay local, so migration is gradual.

Config comes from five variables (`R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_BASE_URL`) which must
be all set or all unset (the server throws on a partial set), or from the encrypted config store written by an admin page.

## Share image

`/p/<id>/preview.jpg?v=<content version>`: 1200x630 JPEG composed with sharp from the first photo (cropped to a square) and an SVG with the
title and price; falls back to text only. The `v` value changes when the title, price, expiry or photo changes so social platforms refetch;
an in-memory LRU of 32 avoids recomputing. Platforms cache previews on their side; use their debugger tools to refresh.
