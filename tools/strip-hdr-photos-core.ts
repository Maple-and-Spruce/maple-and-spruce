/**
 * Pure planning logic for `strip-hdr-photos.ts`: which Firestore fields hold
 * photo URLs, where each URL lives in Storage, and how a document's fields
 * change once some of its photos have been replaced. No I/O here, so it can be
 * unit-tested; the runner does the downloading, re-encoding and writing.
 */

/** A photo URL as a document stores it: a single field or a gallery slot. */
export interface PhotoRef {
  collection: string;
  docId: string;
  /** `imageUrl`, `photoUrl`, or `galleryImages[3]` */
  field: string;
  url: string;
}

/** The fields, per collection, that hold photos shown on the public site. */
export const PHOTO_FIELDS: Record<
  string,
  { single: readonly string[]; gallery: readonly string[] }
> = {
  classes: { single: ['imageUrl'], gallery: ['galleryImages'] },
  classCategories: { single: ['imageUrl'], gallery: ['galleryImages'] },
  artists: { single: ['photoUrl'], gallery: [] },
  instructors: { single: ['photoUrl'], gallery: [] },
};

type DocData = Record<string, unknown>;

function isGallery(value: unknown): value is Array<{ url?: unknown }> {
  return Array.isArray(value);
}

/** Every photo URL a document holds, in the fields `PHOTO_FIELDS` names. */
export function collectPhotoRefs(
  collection: string,
  docId: string,
  data: DocData,
): PhotoRef[] {
  const fields = PHOTO_FIELDS[collection];
  if (!fields) return [];
  const refs: PhotoRef[] = [];
  for (const field of fields.single) {
    const url = data[field];
    if (typeof url === 'string' && url) {
      refs.push({ collection, docId, field, url });
    }
  }
  for (const field of fields.gallery) {
    const gallery = data[field];
    if (!isGallery(gallery)) continue;
    gallery.forEach((image, index) => {
      if (image && typeof image.url === 'string' && image.url) {
        refs.push({
          collection,
          docId,
          field: `${field}[${index}]`,
          url: image.url,
        });
      }
    });
  }
  return refs;
}

/**
 * The bucket and object path behind a Firebase Storage download URL, or
 * `undefined` for a URL that is not one (a Webflow CDN link, say): those are
 * reported, never rewritten.
 *
 * `https://firebasestorage.googleapis.com/v0/b/<bucket>/o/<encoded path>?alt=media`
 */
export function parseStorageUrl(
  url: string,
): { bucket: string; path: string } | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.hostname !== 'firebasestorage.googleapis.com') return undefined;
  const match = parsed.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
  if (!match) return undefined;
  return { bucket: match[1], path: decodeURIComponent(match[2]) };
}

/** The public download URL for an object, in the form the upload functions return. */
export function storageUrl(bucket: string, path: string): string {
  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media`;
}

/**
 * Where the SDR copy of a photo goes: beside the original, with `-sdr.jpg`.
 * A new path, not an overwrite, so the URL changes: Webflow copies a photo
 * into its own CDN when the field changes, and would keep serving the HDR
 * copy if the URL stayed the same.
 */
export function sdrPath(path: string): string {
  const slash = path.lastIndexOf('/');
  const dir = path.slice(0, slash + 1);
  const name = path.slice(slash + 1).replace(/\.[^.]+$/, '');
  return `${dir}${name}-sdr.jpg`;
}

/**
 * The fields to write on one document, given old URL → new URL replacements.
 * A gallery is rewritten whole (Firestore cannot set one array element),
 * keeping every other entry and its alt text. Returns `undefined` when the
 * document holds none of the replaced URLs.
 */
export function planDocUpdate(
  collection: string,
  data: DocData,
  replacements: ReadonlyMap<string, string>,
): DocData | undefined {
  const fields = PHOTO_FIELDS[collection];
  if (!fields) return undefined;
  const update: DocData = {};
  for (const field of fields.single) {
    const url = data[field];
    if (typeof url === 'string' && replacements.has(url)) {
      update[field] = replacements.get(url);
    }
  }
  for (const field of fields.gallery) {
    const gallery = data[field];
    if (!isGallery(gallery)) continue;
    let changed = false;
    const next = gallery.map((image) => {
      const url = image?.url;
      if (typeof url === 'string' && replacements.has(url)) {
        changed = true;
        return { ...image, url: replacements.get(url) };
      }
      return image;
    });
    if (changed) update[field] = next;
  }
  return Object.keys(update).length > 0 ? update : undefined;
}
