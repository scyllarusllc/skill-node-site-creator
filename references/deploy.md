# Deploy (systemd + Caddy)

Only when the user asks: this is outward-facing and restarts a service.

1. **Runtime**: Node >= 22.13 (`node:sqlite`; Node 18/20 cannot run this). Saipan Finds copies a Node 24 binary into `.runtime/node` (`make start`)
   or installs it at `/opt/node24`; do either, but make the systemd `ExecStart` use that exact binary, not whatever `node` is on `PATH`.
2. **Files**: `/opt/<slug>` (or the project directory), `npm ci --include=optional` (sharp ships platform binaries as optional packages), `npm run build`.
3. **Environment**: `/opt/<slug>/.env` mode 600 with `APP_ORIGIN=https://<domain>`, `ADMIN_EMAIL`, Google credentials, and optionally `DATABASE_PATH`,
   `MEDIA_PATH` outside the code directory. The unit loads it with `EnvironmentFile=`.
4. **Unit**: `deploy/<slug>.service` (copy to `/etc/systemd/system/`), `systemctl daemon-reload && systemctl enable --now <slug>`. It binds
   `127.0.0.1:<port>` only. With `ProtectSystem=strict` add every writable path to `ReadWritePaths=` (database directory, media directory).
5. **Caddy**: add `deploy/Caddyfile.snippet`, `caddy validate --config /etc/caddy/Caddyfile`, then `systemctl reload caddy`. If the host uses a JSON
   config (Saipan Finds does: `/tpdata/caddy/config.json`) edit that instead and keep a copy before changing it. Behind Cloudflare an unconfigured
   host gives 525; behind a plain proxy it gives a Caddy 404/connection error.
6. **Verify**: `curl -sI https://<domain>/` (200, CSP header), `/sitemap.xml`, `/api/session`, sign in with Google, publish a harmless test listing with a
   photo, open its `/p/<id>` and `/preview.jpg`, delete it.
7. **Restart behaviour**: a restart interrupts requests for about a second and clears in-memory caches and rate limits. Database migrations run at start.

## Backups and migration

`node scripts/migrate.mjs /abs/path/app.sqlite` writes `app.sqlite.before-migrate-<time>.sqlite` using SQLite's backup API (includes data still in the WAL),
opens the database (which applies pending migrations), runs `PRAGMA foreign_key_check`. Back up `MEDIA_PATH` separately (rsync). Restoring = stop the service,
put both back, start.

## GitHub is not deployment

Merging code does not change the running site. A change is finished only after: code on the server, dependencies installed, `npm run build`, service restarted,
and the public URL checked.
