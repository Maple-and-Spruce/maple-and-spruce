/**
 * Pure planning logic for `backfill-image-sizes.ts`, kept apart so it can be
 * unit tested without Firestore, Storage or `sips`.
 */

/**
 * The portal's upload sizes (edges mirror `IMAGE_SIZES` in @maple/react/ui).
 *
 * Quality is a `sips` preset, not a number: sips' numeric `formatOptions`
 * came out far larger than a browser's encoder at the same figure (a real
 * 4 MB class photo: 670 KB at "70" vs 400 KB at "normal", with no visible
 * difference at card or page size). "normal" lands close to what the
 * portal's canvas encoder produces at 0.82.
 */
export const BACKFILL_SIZES = {
  full: { maxEdge: 1600, quality: 'normal' },
  thumbnail: { maxEdge: 800, quality: 'normal' },
} as const;

/** Under this size and edge, a full image is left as it is. */
export const ALREADY_SMALL_BYTES = 500 * 1024;

/** Suffixes this script writes. A path carrying one was already processed. */
export const FULL_SUFFIX = '_opt';
export const THUMB_SUFFIX = '_thumb';

/** Which image fields each collection has. */
export type CollectionName =
  | 'classes'
  | 'classCategories'
  | 'instructors'
  | 'artists';

export const COLLECTIONS: readonly CollectionName[] = [
  // Instructors first: a class's Webflow item copies the instructor photo
  // when it syncs, so the classes processed after pick up the new one.
  'instructors',
  'artists',
  'classCategories',
  'classes',
];

export interface GalleryImageLike {
  url: string;
  alt: string;
}

/** One image the backfill should look at. */
export interface ImageTarget {
  /** Where it lives on the document. */
  field: 'imageUrl' | 'photoUrl' | 'galleryImages';
  /** Index into `galleryImages`; undefined otherwise. */
  index?: number;
  url: string;
  /** Also produce a card thumbnail (class primary image only). */
  wantsThumbnail: boolean;
}

export function imageTargets(
  collection: CollectionName,
  data: Record<string, unknown>
): ImageTarget[] {
  const targets: ImageTarget[] = [];
  const str = (v: unknown): string | undefined =>
    typeof v === 'string' && v.length > 0 ? v : undefined;

  if (collection === 'classes') {
    const imageUrl = str(data['imageUrl']);
    if (imageUrl) {
      // A class that already has a thumbnail was uploaded through the new
      // portal (or already backfilled): its image is already sized.
      if (!str(data['thumbnailUrl'])) {
        targets.push({ field: 'imageUrl', url: imageUrl, wantsThumbnail: true });
      }
    }
  }
  if (collection === 'instructors' || collection === 'artists') {
    const photoUrl = str(data['photoUrl']);
    if (photoUrl) {
      targets.push({ field: 'photoUrl', url: photoUrl, wantsThumbnail: false });
    }
  }
  if (collection === 'classes' || collection === 'classCategories') {
    const gallery = data['galleryImages'];
    if (Array.isArray(gallery)) {
      gallery.forEach((img: unknown, index) => {
        const url =
          img && typeof img === 'object'
            ? str((img as Record<string, unknown>)['url'])
            : undefined;
        if (url) {
          targets.push({
            field: 'galleryImages',
            index,
            url,
            wantsThumbnail: false,
          });
        }
      });
    }
  }
  return targets;
}

/**
 * The object path inside `bucket` that a public Firebase Storage URL points
 * at, or undefined for any other URL (an external image, another bucket).
 */
export function storagePathFromUrl(
  url: string,
  bucket: string
): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.hostname !== 'firebasestorage.googleapis.com') return undefined;
  const prefix = `/v0/b/${bucket}/o/`;
  if (!parsed.pathname.startsWith(prefix)) return undefined;
  return decodeURIComponent(parsed.pathname.slice(prefix.length));
}

/** The public URL format the upload functions return. */
export function publicUrlFor(path: string, bucket: string): string {
  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media`;
}

/** True if this script (or the new portal's thumbnail upload) wrote the path. */
export function isProcessedPath(path: string): boolean {
  const stem = path.replace(/\.[^./]+$/, '');
  return stem.endsWith(FULL_SUFFIX) || stem.endsWith(THUMB_SUFFIX);
}

/** `classes/x/photo_1.png` + `_opt`, `jpeg` -> `classes/x/photo_1_opt.jpeg` */
export function derivedPath(
  path: string,
  suffix: string,
  extension: string
): string {
  const stem = path.replace(/\.[^./]+$/, '');
  return `${stem}${suffix}.${extension}`;
}

export interface SourceInfo {
  width: number;
  height: number;
  bytes: number;
  /** A PNG with an alpha channel. Kept as PNG so transparency survives. */
  keepsAlpha: boolean;
}

/** Whether the full-size image needs re-encoding at all. */
export function needsFullResize(info: SourceInfo): boolean {
  return (
    Math.max(info.width, info.height) > BACKFILL_SIZES.full.maxEdge ||
    info.bytes > ALREADY_SMALL_BYTES
  );
}

/** The document update that swaps old URLs for new ones. */
export function buildUpdate(
  data: Record<string, unknown>,
  replacements: Array<{ target: ImageTarget; url: string; thumbnailUrl?: string }>
): Record<string, unknown> {
  const update: Record<string, unknown> = {};
  let gallery: GalleryImageLike[] | undefined;
  for (const { target, url, thumbnailUrl } of replacements) {
    if (target.field === 'galleryImages' && target.index !== undefined) {
      gallery ??= (data['galleryImages'] as GalleryImageLike[]).map((g) => ({
        ...g,
      }));
      gallery[target.index] = { ...gallery[target.index], url };
    } else {
      update[target.field] = url;
      if (thumbnailUrl) update['thumbnailUrl'] = thumbnailUrl;
    }
  }
  if (gallery) update['galleryImages'] = gallery;
  return update;
}
