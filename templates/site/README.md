# @@NAME@@

Node.js (built-in `node:sqlite`, no web framework) + vanilla JS front end + sharp for photos.
Started from the `node-site-creator` skill (patterns learned from Saipan Finds).

    cp .env.example .env && chmod 600 .env      # set APP_ORIGIN, ADMIN_EMAIL, Google credentials
    npm install && npm run build && npm run dev

Pages are generated: edit `templates/` and `locales/ui.json`, never `public/*.html`. Database: `storage/@@SLUG@@.sqlite`
(back up with `node scripts/migrate.mjs /absolute/path/to/file.sqlite`, it writes a consistent copy first).
See `deploy/` for the systemd unit and the Caddy snippet.
