// All configuration comes from environment variables (optionally loaded from .env). Nothing secret is ever hard-coded.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./', import.meta.url));
const envFile = path.join(root, '.env');
if (process.env.LOAD_ENV !== '0' && existsSync(envFile)) process.loadEnvFile(envFile);

const port = Number(process.env.PORT || @@PORT@@);
export const config = {
  root,
  port,
  origin: new URL(process.env.APP_ORIGIN || `http://127.0.0.1:${port}`).origin,
  databaseFile: process.env.DATABASE_PATH || path.join(root, 'storage', '@@SLUG@@.sqlite'),
  mediaDir: process.env.MEDIA_PATH || '',
  adminEmail: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
  google: { clientId: process.env.GOOGLE_CLIENT_ID || '', clientSecret: process.env.GOOGLE_CLIENT_SECRET || '' },
  automationToken: process.env.AUTOMATION_TOKEN || '',
  automationEmail: (process.env.AUTOMATION_EMAIL || '').trim().toLowerCase(),
  locales: ['en', 'zh'],
};
if (!config.mediaDir) config.mediaDir = path.join(path.dirname(config.databaseFile), 'uploads');
