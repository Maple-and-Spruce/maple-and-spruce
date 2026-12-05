/**
 * One-time backfill: shrink images uploaded before the portal resized them,
 * and give every class a card-sized thumbnail.
 *
 * WHY: until Nov 2026 the upload functions stored photos byte for byte, so
 * class photos sat in Firebase Storage (and so in the Webflow CMS) at 2-4 MB
 * and 4000+ px. Webflow serves CMS images as stored and bills the site for
 * every byte, and /upcoming-classes alone cost ~25 MB per visit. New uploads
 * are resized in the browser (`prepareImage` in @maple/react/ui); this does
 * the same for what is already there.
 *
 * What it does, per document:
 *   - classes:          imageUrl -> 1600 px, plus thumbnailUrl at 800 px;
 *                       each galleryImages[].url -> 1600 px
 *   - classCategories:  each galleryImages[].url -> 1600 px
 *   - instructors, artists: photoUrl -> 1600 px
 *
 * The resized copies are written NEXT TO the originals (`..._opt.jpeg`,
 * `..._thumb.jpeg`); nothing is deleted, so pointing a field back at the old
 * URL undoes it. The Firestore write fires the existing Webflow sync
 * triggers, which re-import the image into the CMS. `updatedAt` is left
 * alone.
 *
 * Idempotent: processed paths carry a suffix and are skipped, and a class
 * with a thumbnailUrl is treated as done. Dry-run by default.
 *
 * Resizing uses macOS `sips`, so this runs on a Mac. JPEG output at sips'
 * "normal" quality (see BACKFILL_SIZES); a PNG with an alpha channel stays PNG.
 *
 * Usage:
 *   npx tsx tools/backfill-image-sizes.ts                        # dry-run, dev
 *   npx tsx tools/backfill-image-sizes.ts --execute              # write, dev
 *   npx tsx tools/backfill-image-sizes.ts --prod                 # dry-run, prod
 *   npx tsx tools/backfill-image-sizes.ts --prod --execute       # write, prod
 *   ... --collection classes     # only one collection
 *   ... --limit 3                # stop after N documents change (try it out)
 *
 * Auth: application-default credentials (`gcloud auth application-default
 * login`), like the other tools here.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import {
  BACKFILL_SIZES,
  buildUpdate,
  COLLECTIONS,
  derivedPath,
  FULL_SUFFIX,
  imageTargets,
  isProcessedPath,
  needsFullResize,
  publicUrlFor,
  storagePathFromUrl,
  THUMB_SUFFIX,
  type CollectionName,
  type ImageTarget,
  type SourceInfo,
} from './backfill-image-sizes-core';

const args = process.argv.slice(2);
const isProd = args.includes('--prod');
const execute = args.includes('--execute');
const argValue = (flag: string): string | undefined => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const onlyCollection = argValue('--collection') as CollectionName | undefined;
const limit = argValue('--limit') ? Number(argValue('--limit')) : Infinity;

if (onlyCollection && !COLLECTIONS.includes(onlyCollection)) {
  console.error(`--collection must be one of: ${COLLECTIONS.join(', ')}`);
  process.exit(1);
}
if (process.platform !== 'darwin') {
  console.error('This script resizes with macOS `sips`; run it on a Mac.');
  process.exit(1);
}

const projectId = isProd ? 'maple-and-spruce' : 'maple-and-spruce-dev';
const bucketName = `${projectId}.firebasestorage.app`;
const app = initializeApp({ projectId, storageBucket: bucketName });
const db = getFirestore(app);
const bucket = getStorage(app).bucket(bucketName);
const work = mkdtempSync(join(tmpdir(), 'image-backfill-'));

const kb = (n: number): string => `${Math.round(n / 1024)} KB`;

/** Absolute path: macOS ships sips here, and PATH is not trusted. */
const SIPS = '/usr/bin/sips';

function sipsInfo(file: string): Omit<SourceInfo, 'bytes'> {
  const out = execFileSync(SIPS, [
    '-g',
    'pixelWidth',
    '-g',
    'pixelHeight',
    '-g',
    'hasAlpha',
    '-g',
    'format',
    file,
  ]).toString();
  const get = (key: string): string =>
    out.match(new RegExp(`${key}: (\\S+)`))?.[1] ?? '';
  return {
    width: Number(get('pixelWidth')),
    height: Number(get('pixelHeight')),
    keepsAlpha: get('format') === 'png' && get('hasAlpha') === 'yes',
  };
}

/** Resize `src` into a new file; returns its path, type and size. */
function resize(
  src: string,
  name: string,
  maxEdge: number,
  quality: string,
  keepsAlpha: boolean
): { file: string; contentType: string; extension: string; bytes: number } {
  const extension = keepsAlpha ? 'png' : 'jpeg';
  const file = join(work, `${name}.${extension}`);
  // sips -Z never upscales, and keeps the EXIF orientation tag, so a
  // rotated phone photo still shows upright.
  execFileSync(SIPS, [
    '-Z',
    String(maxEdge),
    '-s',
    'format',
    extension,
    ...(keepsAlpha ? [] : ['-s', 'formatOptions', quality]),
    src,
    '--out',
    file,
  ]);
  return {
    file,
    contentType: keepsAlpha ? 'image/png' : 'image/jpeg',
    extension,
    bytes: statSync(file).size,
  };
}

async function upload(
  localFile: string,
  path: string,
  contentType: string
): Promise<string> {
  await bucket.file(path).save(readFileSync(localFile), {
    metadata: { contentType, cacheControl: 'public, max-age=31536000' },
  });
  return publicUrlFor(path, bucketName);
}

interface Totals {
  docs: number;
  images: number;
  before: number;
  after: number;
}
const totals: Totals = { docs: 0, images: 0, before: 0, after: 0 };
let counter = 0;

/** Process one image. Returns the new URL(s), or undefined to leave it. */
async function processTarget(
  target: ImageTarget
): Promise<{ url: string; thumbnailUrl?: string } | undefined> {
  const path = storagePathFromUrl(target.url, bucketName);
  if (!path) {
    console.log(`    skip (not in ${bucketName}): ${target.url.slice(0, 80)}`);
    return undefined;
  }
  if (isProcessedPath(path)) return undefined;

  const [buffer] = await bucket.file(path).download();
  const src = join(work, `src-${++counter}`);
  writeFileSync(src, buffer);
  const info: SourceInfo = { ...sipsInfo(src), bytes: buffer.length };
  const indexSuffix = target.index === undefined ? '' : `[${target.index}]`;
  const label = `${target.field}${indexSuffix}`;

  let url = target.url;
  let afterBytes = info.bytes;
  if (needsFullResize(info)) {
    const full = resize(
      src,
      `full-${counter}`,
      BACKFILL_SIZES.full.maxEdge,
      BACKFILL_SIZES.full.quality,
      info.keepsAlpha
    );
    if (full.bytes < info.bytes) {
      const dest = derivedPath(path, FULL_SUFFIX, full.extension);
      url = execute
        ? await upload(full.file, dest, full.contentType)
        : publicUrlFor(dest, bucketName);
      afterBytes = full.bytes;
    }
  }

  let thumbnailUrl: string | undefined;
  let thumbBytes: number | undefined;
  if (target.wantsThumbnail) {
    const thumb = resize(
      src,
      `thumb-${counter}`,
      BACKFILL_SIZES.thumbnail.maxEdge,
      BACKFILL_SIZES.thumbnail.quality,
      info.keepsAlpha
    );
    const dest = derivedPath(path, THUMB_SUFFIX, thumb.extension);
    thumbnailUrl = execute
      ? await upload(thumb.file, dest, thumb.contentType)
      : publicUrlFor(dest, bucketName);
    thumbBytes = thumb.bytes;
  }

  if (url === target.url && !thumbnailUrl) {
    console.log(`    ${label}: already small (${info.width}x${info.height}, ${kb(info.bytes)})`);
    return undefined;
  }

  totals.images += 1;
  totals.before += info.bytes;
  totals.after += afterBytes;
  console.log(
    `    ${label}: ${info.width}x${info.height} ${kb(info.bytes)} -> ${kb(afterBytes)}` +
      (thumbBytes !== undefined ? `, thumbnail ${kb(thumbBytes)}` : '')
  );
  return { url, thumbnailUrl };
}

type Replacement = { target: ImageTarget; url: string; thumbnailUrl?: string };

/** Process every image on one document. Returns true if it changed. */
async function processDoc(
  collection: CollectionName,
  doc: FirebaseFirestore.QueryDocumentSnapshot
): Promise<boolean> {
  const data = doc.data();
  const targets = imageTargets(collection, data);
  if (targets.length === 0) return false;

  console.log(`  ${doc.id}`);
  const replacements: Replacement[] = [];
  for (const target of targets) {
    try {
      const result = await processTarget(target);
      if (result) replacements.push({ target, ...result });
    } catch (err) {
      // One bad file should not stop the rest; it is reported and left.
      console.error(`    FAILED ${target.field}: ${(err as Error).message}`);
    }
  }
  if (replacements.length === 0) return false;

  const update = buildUpdate(data, replacements);
  totals.docs += 1;
  if (execute) {
    await doc.ref.update(update);
    console.log(`    updated ${Object.keys(update).join(', ')}`);
  } else {
    console.log(`    would update ${Object.keys(update).join(', ')}`);
  }
  return true;
}

async function run(): Promise<void> {
  console.log(
    `\n=== Backfill image sizes on ${projectId} (${execute ? 'EXECUTE' : 'DRY-RUN'}) ===\n`
  );
  const collections = onlyCollection ? [onlyCollection] : COLLECTIONS;
  let changedDocs = 0;
  for (const collection of collections) {
    console.log(`\n# ${collection}`);
    const snapshot = await db.collection(collection).get();
    for (const doc of snapshot.docs) {
      if (changedDocs >= limit) break;
      if (await processDoc(collection, doc)) changedDocs += 1;
    }
  }

  console.log(
    `\n${execute ? 'Updated' : 'Would update'} ${totals.docs} documents, ` +
      `${totals.images} images: ${kb(totals.before)} -> ${kb(totals.after)} ` +
      `(full-size only; thumbnails are extra and only used on cards).`
  );
  if (!execute) console.log('Dry run. Re-run with --execute to write.');
}

run()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => rmSync(work, { recursive: true, force: true }));
