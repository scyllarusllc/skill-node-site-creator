// Safe manual migration: consistent backup first (SQLite backup API, includes WAL data), then open (which migrates), then check.
//   node scripts/migrate.mjs /absolute/path/to/app.sqlite
import { DatabaseSync, backup } from 'node:sqlite';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { openDatabase } from '../db.mjs';

const file = process.argv[2];
if (!file || !path.isAbsolute(file) || !existsSync(file)) { console.error('Usage: node scripts/migrate.mjs /absolute/path/to/existing.sqlite'); process.exit(1); }
const copy = `${file}.before-migrate-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`;
const source = new DatabaseSync(file);
await backup(source, copy);
source.close();
console.log('Backup written to', copy);
const db = openDatabase(file);
const problems = db.raw.prepare('PRAGMA foreign_key_check').all();
if (problems.length) { console.error('Foreign key problems:', problems); process.exit(1); }
console.log('Schema version', db.raw.prepare('PRAGMA user_version').get().user_version);
db.close();
