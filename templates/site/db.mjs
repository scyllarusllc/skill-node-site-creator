// SQLite through Node's built-in node:sqlite. Migrations are additive and numbered with PRAGMA user_version.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID, randomInt } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

// Add a new string to the end for every schema change. Never edit or reorder existing entries.
const MIGRATIONS = [
  `CREATE TABLE users (id TEXT PRIMARY KEY, google_sub TEXT UNIQUE NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL DEFAULT '');
   CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
   CREATE TABLE oauth_states (state_hash TEXT PRIMARY KEY, verifier TEXT NOT NULL, next TEXT NOT NULL, expires INTEGER NOT NULL);
   CREATE TABLE listings (
     id TEXT PRIMARY KEY, public_id TEXT UNIQUE NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id),
     title TEXT NOT NULL, description TEXT NOT NULL, price_cents INTEGER NOT NULL, contact TEXT NOT NULL,
     expires TEXT NOT NULL, created TEXT NOT NULL, request_hash TEXT NOT NULL);
   CREATE INDEX listings_created_desc ON listings(created DESC);
   CREATE INDEX listings_owner_created_desc ON listings(owner_id, created DESC);
   CREATE TABLE listing_images (
     listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE, filename TEXT UNIQUE NOT NULL,
     position INTEGER NOT NULL, PRIMARY KEY (listing_id, position));
   CREATE TABLE pending_media_deletes (filename TEXT PRIMARY KEY, attempted_at INTEGER NOT NULL DEFAULT 0);`,
];

export function openDatabase(file) {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  const current = db.prepare('PRAGMA user_version').get().user_version;
  if (current > MIGRATIONS.length) { db.close(); throw new Error('Database schema is newer than this application'); }
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000');
  for (let version = current; version < MIGRATIONS.length; version++) {
    db.exec('BEGIN IMMEDIATE');
    try { db.exec(MIGRATIONS[version]); db.exec(`PRAGMA user_version = ${version + 1}`); db.exec('COMMIT'); }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }

  const transaction = (work) => {
    db.exec('BEGIN IMMEDIATE');
    try { const result = work(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  const publicId = () => {
    for (;;) {
      const code = Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
      if (!db.prepare('SELECT 1 FROM listings WHERE public_id=?').get(code)) return code;
    }
  };
  const photos = (id) => db.prepare('SELECT filename FROM listing_images WHERE listing_id=? ORDER BY position').all(id).map((r) => r.filename);
  const shape = ({ owner_id, price_cents, public_id, request_hash, ...item }, userId) => {
    const images = photos(item.id).map((name) => `/media/${encodeURIComponent(item.id)}/${name}`);
    return { ...item, priceCents: price_cents, publicId: public_id, publicPath: `/p/${public_id}`, images,
      thumb: images[0] ? `${images[0]}?w=480` : null, canEdit: Boolean(userId && owner_id === userId) };
  };

  return {
    close: () => db.close(),
    raw: db,
    // ---- users and sessions
    googleUser(sub, email) {
      const existing = db.prepare('SELECT id,email FROM users WHERE google_sub=?').get(sub);
      if (existing) { db.prepare('UPDATE users SET email=? WHERE id=?').run(email, existing.id); return { ...existing, email }; }
      const id = randomUUID(); db.prepare('INSERT INTO users (id,google_sub,email) VALUES (?,?,?)').run(id, sub, email); return { id, email };
    },
    userByEmail: (email) => db.prepare('SELECT id,email,name FROM users WHERE lower(email)=lower(?)').get(email) || null,
    createSession(hash, userId, days = 30) {
      db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
      db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(hash, userId, Date.now() + days * 86400000);
    },
    session: (hash) => db.prepare('SELECT users.id,users.email,users.name FROM sessions JOIN users ON users.id=sessions.user_id WHERE token_hash=? AND expires>?').get(hash, Date.now()) || null,
    endSession: (hash) => db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hash),
    startOAuth(hash, verifier, next) {
      db.prepare('DELETE FROM oauth_states WHERE expires<=?').run(Date.now());
      db.prepare('INSERT INTO oauth_states VALUES (?,?,?,?)').run(hash, verifier, next, Date.now() + 600000);
    },
    takeOAuth(hash) {   // One-time: the row is deleted as it is read.
      const row = db.prepare('DELETE FROM oauth_states WHERE state_hash=? RETURNING *').get(hash);
      return row && row.expires > Date.now() ? row : null;
    },
    // ---- listings
    listings: (userId) => db.prepare('SELECT * FROM listings ORDER BY created DESC').all().map((r) => shape(r, userId)),
    myListings: (userId) => db.prepare('SELECT * FROM listings WHERE owner_id=? ORDER BY created DESC').all(userId).map((r) => shape(r, userId)),
    listingById(id, userId) { const row = db.prepare('SELECT * FROM listings WHERE id=?').get(id); return row ? shape(row, userId) : null; },
    listingByPublicId(code, userId) { const row = db.prepare('SELECT * FROM listings WHERE public_id=?').get(code); return row ? shape(row, userId) : null; },
    owns: (id, userId) => Boolean(userId && db.prepare('SELECT owner_id FROM listings WHERE id=?').get(id)?.owner_id === userId),
    hasPhoto: (id, filename) => Boolean(db.prepare('SELECT 1 FROM listing_images WHERE listing_id=? AND filename=?').get(id, filename)),
    photos,
    /** 'new' | 'replay' (same owner, same content: safe retry) | 'conflict' (id taken by something else). */
    creationState(id, ownerId, hash) {
      const row = db.prepare('SELECT owner_id,request_hash FROM listings WHERE id=?').get(id);
      return !row ? 'new' : row.owner_id === ownerId && row.request_hash === hash ? 'replay' : 'conflict';
    },
    saveListing(item, ownerId, hash, imageNames, editing) {
      return transaction(() => {
        if (!editing) {
          if (this.creationState(item.id, ownerId, hash) !== 'new') return { state: this.creationState(item.id, ownerId, hash) };
          db.prepare('INSERT INTO listings (id,public_id,owner_id,title,description,price_cents,contact,expires,created,request_hash) VALUES (?,?,?,?,?,?,?,?,?,?)')
            .run(item.id, publicId(), ownerId, item.title, item.description, item.priceCents, item.contact, item.expires, item.created, hash);
        } else {
          if (!this.owns(item.id, ownerId)) return { state: 'forbidden' };
          db.prepare('UPDATE listings SET title=?,description=?,price_cents=?,contact=?,expires=?,request_hash=? WHERE id=?')
            .run(item.title, item.description, item.priceCents, item.contact, item.expires, hash, item.id);
        }
        const old = photos(item.id);
        db.prepare('DELETE FROM listing_images WHERE listing_id=?').run(item.id);
        imageNames.forEach((name, index) => db.prepare('INSERT INTO listing_images VALUES (?,?,?)').run(item.id, name, index));
        const removed = old.filter((name) => !imageNames.includes(name));
        removed.forEach((name) => db.prepare('INSERT OR IGNORE INTO pending_media_deletes (filename) VALUES (?)').run(name));
        return { state: 'saved', removed };
      });
    },
    remove(id) {
      return transaction(() => {
        const names = photos(id);
        const changed = db.prepare('DELETE FROM listings WHERE id=?').run(id).changes > 0;
        if (changed) names.forEach((name) => db.prepare('INSERT OR IGNORE INTO pending_media_deletes (filename) VALUES (?)').run(name));
        return changed;
      });
    },
    sitemapEntries: () => db.prepare('SELECT public_id FROM listings WHERE expires>=?').all(new Date().toISOString().slice(0, 10)).map((r) => `/p/${r.public_id}`),
    // ---- media delete queue: files are removed after the database commit, retried if the disk or bucket fails
    enqueueMediaDelete: (name) => db.prepare('INSERT OR IGNORE INTO pending_media_deletes (filename) VALUES (?)').run(name),
    pendingMediaDeletes: (limit = 100) => db.prepare('SELECT filename FROM pending_media_deletes ORDER BY attempted_at, rowid LIMIT ?').all(limit).map((r) => r.filename),
    completeMediaDelete: (name) => db.prepare('DELETE FROM pending_media_deletes WHERE filename=?').run(name),
    deferMediaDelete: (name) => db.prepare('UPDATE pending_media_deletes SET attempted_at=? WHERE filename=?').run(Date.now(), name),
  };
}
