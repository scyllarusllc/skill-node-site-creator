# skill-node-site-creator

A Claude Code skill that builds community / listings websites in the stack learned from the Saipan Finds project:

**Node.js 22+ with built-in `node:sqlite` (no web framework) + generated multilingual static pages + vanilla JS + Google sign-in (PKCE) +
validated photo uploads (sharp, optional Cloudflare R2 direct upload) + public share pages with Open Graph images + systemd and Caddy.**

## Use it

```sh
ln -s ~/github/skill-node-site-creator ~/.claude/skills/node-site-creator      # personal skill
python3 scripts/scaffold.py ~/github/island-board --name "Island Board" --port 4180 --domain board.example.com --install --git
cd ~/github/island-board && cp .env.example .env && chmod 600 .env && npm run dev
```

Or just ask Claude: "create a classifieds site", "add photo upload with R2", "add a Korean version".

## What is in here

| Path | What |
|---|---|
| `SKILL.md` | The skill: when to use it, stack table, workflow, conventions |
| `references/` | architecture, photos, auth and security, i18n and SEO, deploy, gotchas |
| `templates/site/` | A working listings board with `@@TOKENS@@` (browse, publish with photos, edit, delete, my posts, share pages, automation API) |
| `templates/optional/` | R2 direct-upload module and encrypted config store, not wired in by default |
| `scripts/scaffold.py` | Copies `templates/site`, fills the tokens, optionally installs, builds and commits |

## Verified

The scaffold was generated and run: all pages, sign-in-gated writes, same-origin check, idempotent create, conflict handling, fake-image rejection,
owner-only edit and delete, photo cleanup after delete, thumbnails, share image, sitemap, XSS escaping, automation API gates, and the publish flow in a
390 px browser with no console errors. Google OAuth itself needs real credentials and was not exercised (a seeded session was used instead).

No test files are included on purpose.

MIT licensed.
