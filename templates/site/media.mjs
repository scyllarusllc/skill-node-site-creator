// Photo pipeline. The browser's claims (file name, MIME type) are never trusted: the bytes are fully decoded and re-encoded.
import sharp from 'sharp';
import { mkdir, writeFile, unlink, readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { MAX_PHOTO_BYTES, PHOTO_TYPES } from './public/submission.js';

const bad = () => Object.assign(new Error('invalid_photo'), { status: 400 });
const FORMAT = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };

/** Check declared type == real format, reject animation/SVG/huge pixels, fix rotation, resize to 1600px, strip metadata, WebP. */
export async function normalizePhoto(input, type) {
  if (!PHOTO_TYPES.includes(type) || !input.length || input.length > MAX_PHOTO_BYTES) throw bad();
  try {
    const image = sharp(input, { limitInputPixels: 25_000_000, failOn: 'warning' });
    const meta = await image.metadata();
    if (meta.format !== FORMAT[type] || meta.pages > 1) throw new Error();
    return await image.rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  } catch { throw bad(); }
}
export async function preparePhoto(file) {
  if (!PHOTO_TYPES.includes(file.type) || !file.size || file.size > MAX_PHOTO_BYTES) throw bad();
  return normalizePhoto(Buffer.from(await file.arrayBuffer()), file.type);
}

/** Private directory outside public/: 0700 directory, 0600 files, random names, read only by exact name pattern. */
export function mediaStore(directory) {
  return {
    async write(bytes) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const name = randomUUID() + '.webp', target = path.join(directory, name);
      await writeFile(target, bytes, { flag: 'wx', mode: 0o600 });
      return name;
    },
    async remove(name) { if (name) await unlink(path.join(directory, name)).catch((e) => { if (e.code !== 'ENOENT') throw e; }); },
    async read(name) { if (!/^[a-f0-9-]{36}\.webp$/.test(name)) throw new Error('missing'); return readFile(path.join(directory, name)); },
  };
}
