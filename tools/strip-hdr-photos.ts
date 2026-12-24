/**
 * Strip HDR from the photos already on the public site.
 *
 * Uploads now go through the canvas whenever a photo carries a gain map (see
 * `image-hdr.ts` in `@maple/ts/validation`), but photos uploaded before that
 * still glow on HDR screens and make the rest of the page look dim. This finds
 * them and replaces each with a plain SDR sRGB JPEG.
 *
 * For every photo URL on a class, class category, artist or instructor:
 *   1. download it from Storage and look for HDR markers (`hasHdrData`);
 *   2. re-encode an HDR one with sharp: EXIF rotation applied, converted to
 *      sRGB, gain map, EXIF (incl. GPS) and ICC dropped, JPEG q85;
 *   3. save it beside the original as `<name>-sdr.jpg` and point every field
 *      that held the old URL at the new one.
 *
 * The URL has to change: the Webflow sync copies a photo into Webflow's CDN
 * when the field changes, and would go on serving the HDR copy otherwise.
 * Writing the field fires `syncClassToWebflow` (and the artist/instructor
 * syncs) as an ordinary edit would. Originals are left in Storage.
 *
 * URLs that are not in Firebase Storage are listed but never touched.
 *
 * Credentials: Application Default Credentials
 *   (gcloud auth application-default login)
 *
 * Usage:
 *   npx tsx tools/strip-hdr-photos.ts                   # dry-run, dev
 *   npx tsx tools/strip-hdr-photos.ts --prod            # dry-run, prod
 *   npx tsx tools/strip-hdr-photos.ts --prod --execute  # rewrite, prod
 */

import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
// Hoisted from `next`, which depends on it; this script is run by hand.
import sharp from 'sharp';
import { hasHdrData } from '@maple/ts/validation';
import {
  PHOTO_FIELDS,
  collectPhotoRefs,
  parseStorageUrl,
  planDocUpdate,
  sdrPath,
  storageUrl,
  type PhotoRef,
} from './strip-hdr-photos-core';

const isProd = process.argv.includes('--prod');
const isExecute = process.argv.includes('--execute');
const projectId = isProd ? 'maple-and-spruce' : 'maple-and-spruce-dev';

const app = initializeApp({ projectId });
const db = getFirestore(app);
const storage = getStorage(app);

async function toSdrJpeg(input: Buffer): Promise<Buffer> {
  return sharp(input)
    .rotate()
    .toColorspace('srgb')
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer();
}

type Docs = Map<string, { collection: string; data: Record<string, unknown> }>;

/** Every document with photo fields, and which of them use each URL. */
async function loadPhotoRefs(): Promise<{
  docs: Docs;
  refsByUrl: Map<string, PhotoRef[]>;
}> {
  const docs: Docs = new Map();
  const refsByUrl = new Map<string, PhotoRef[]>();
  for (const collection of Object.keys(PHOTO_FIELDS)) {
    const snapshot = await db.collection(collection).get();
    for (const doc of snapshot.docs) {
      const data = doc.data();
      docs.set(`${collection}/${doc.id}`, { collection, data });
      for (const ref of collectPhotoRefs(collection, doc.id, data)) {
        refsByUrl.set(ref.url, [...(refsByUrl.get(ref.url) ?? []), ref]);
      }
    }
  }
  return { docs, refsByUrl };
}

/**
 * Check one Storage photo and, if it is HDR, save its SDR copy.
 * Returns the new URL, or `undefined` for a photo that was already SDR.
 */
async function stripOne(
  location: { bucket: string; path: string },
  usedBy: string[],
): Promise<string | undefined> {
  const bucket = storage.bucket(location.bucket);
  const [original] = await bucket.file(location.path).download();
  if (!hasHdrData(original)) return undefined;

  const sdr = await toSdrJpeg(original);
  if (hasHdrData(sdr)) {
    throw new Error('re-encoded copy still carries HDR markers');
  }
  const target = sdrPath(location.path);
  console.log(
    `HDR  ${location.path}  ${Math.round(original.length / 1024)} KB` +
      ` → ${target}  ${Math.round(sdr.length / 1024)} KB\n` +
      `     used by ${usedBy.join(', ')}`,
  );
  if (isExecute) {
    await bucket
      .file(target)
      .save(sdr, { metadata: { contentType: 'image/jpeg' } });
  }
  return storageUrl(location.bucket, target);
}

/** Point every field that held a replaced URL at its SDR copy. */
async function updateDocs(
  docs: Docs,
  replacements: ReadonlyMap<string, string>,
): Promise<number> {
  let updated = 0;
  for (const [key, { collection, data }] of docs) {
    const update = planDocUpdate(collection, data, replacements);
    if (!update) continue;
    updated++;
    console.log(`update ${key}: ${Object.keys(update).join(', ')}`);
    if (isExecute) {
      await db
        .doc(key)
        .update({ ...update, updatedAt: FieldValue.serverTimestamp() });
    }
  }
  return updated;
}

async function main(): Promise<void> {
  console.log(
    `${projectId}: strip HDR from site photos` +
      (isExecute ? '' : ' (dry run)'),
  );

  const { docs, refsByUrl } = await loadPhotoRefs();
  console.log(`${refsByUrl.size} distinct photo URLs\n`);

  const replacements = new Map<string, string>();
  const external: string[] = [];
  let failed = 0;

  for (const [url, refs] of refsByUrl) {
    const usedBy = refs.map((r) => `${r.collection}/${r.docId}.${r.field}`);
    const location = parseStorageUrl(url);
    if (!location) {
      external.push(`${url}  (${usedBy.join(', ')})`);
      continue;
    }
    try {
      const sdrUrl = await stripOne(location, usedBy);
      if (sdrUrl) replacements.set(url, sdrUrl);
    } catch (error) {
      failed++;
      console.error(`FAIL ${location.path}: ${(error as Error).message}`);
    }
  }

  const docsUpdated = await updateDocs(docs, replacements);

  if (external.length > 0) {
    console.log(`\nNot in Firebase Storage, left alone (${external.length}):`);
    for (const line of external) console.log(`  ${line}`);
  }
  console.log(
    `\n${replacements.size} HDR photos, ${docsUpdated} documents` +
      (isExecute ? ' updated' : ' to update') +
      (failed ? `, ${failed} failed` : ''),
  );
  if (!isExecute && replacements.size > 0) {
    console.log('Dry run: re-run with --execute to write.');
  }
  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
