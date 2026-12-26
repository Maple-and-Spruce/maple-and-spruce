/**
 * Shrink a photo in the browser before it is uploaded.
 *
 * A phone photo is 10-15 MB and 4000+ px on the long edge. Nothing we show it
 * on needs that: Webflow class pages and the admin app display it a few
 * hundred pixels wide. Uploading it whole also runs into the upload
 * functions' size cap and the callable request-body limit, because the image
 * travels as base64 (a third bigger again).
 *
 * So every picked photo is decoded, scaled to at most `maxEdge` on its long
 * side, and re-encoded as JPEG before anything else sees it. A file that is
 * already small and small enough is passed through untouched, and so is a GIF
 * (re-encoding would drop its animation), unless it carries HDR data. An HDR
 * photo always goes through the canvas, which keeps only its SDR picture in
 * sRGB, so it cannot glow brighter than the page around it (see `image-hdr.ts`
 * in `@maple/ts/validation`).
 */

import { fileHasHdrData } from '@maple/ts/validation';

/** Types the upload functions accept. What we hand them must be one of these. */
export const UPLOAD_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
] as const;

/**
 * Types the file picker offers. HEIC/HEIF are added because a photo AirDropped
 * from an iPhone to a Mac stays HEIC; browsers that can decode it get a JPEG
 * out of compression, the rest get a clear error.
 */
export const PICKABLE_IMAGE_TYPES = [
  ...UPLOAD_IMAGE_TYPES,
  'image/heic',
  'image/heif',
] as const;

/** Long edge, in px, a photo is scaled down to. */
export const COMPRESS_MAX_EDGE = 2400;
/** JPEG quality used when re-encoding. */
export const COMPRESS_QUALITY = 0.85;
/** Files at or below this size, and within `maxEdge`, are left alone. */
export const COMPRESS_SKIP_BELOW_BYTES = 1024 * 1024;
/** Largest original we will try to decode (guards memory on huge files). */
export const MAX_ORIGINAL_BYTES = 50 * 1024 * 1024;
/** Largest file handed to the upload after compression. */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export type PrepareImageResult =
  { ok: true; file: File } | { ok: false; error: string };

export interface CompressOptions {
  maxEdge?: number;
  quality?: number;
  skipBelowBytes?: number;
}

/** Scale `width` x `height` so the long edge is at most `maxEdge`. */
export function fitWithin(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  const longEdge = Math.max(width, height);
  if (longEdge <= maxEdge) return { width, height };
  const scale = maxEdge / longEdge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** `IMG_1234.HEIC` → `IMG_1234.jpg` */
export function toJpegName(name: string): string {
  const base = name.replace(/\.[^./\\]+$/, '');
  return `${base || 'photo'}.jpg`;
}

function formatMB(bytes: number): string {
  return `${Math.round(bytes / 1024 / 1024)} MB`;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Downscale and re-encode `file` as JPEG. Returns the original when it is
 * already small, is a GIF, or when re-encoding would not make it smaller, but
 * never when it carries HDR data. Throws if the browser cannot decode the
 * image.
 */
export async function compressImage(
  file: File,
  options: CompressOptions = {},
): Promise<File> {
  const maxEdge = options.maxEdge ?? COMPRESS_MAX_EDGE;
  const quality = options.quality ?? COMPRESS_QUALITY;
  const skipBelowBytes = options.skipBelowBytes ?? COMPRESS_SKIP_BELOW_BYTES;

  if (file.type === 'image/gif') return file;

  // `from-image` applies the EXIF rotation, so a portrait phone photo stays
  // portrait once the EXIF block is gone from the re-encoded JPEG.
  const bitmap = await createImageBitmap(file, {
    imageOrientation: 'from-image',
  });
  try {
    const needsResize = Math.max(bitmap.width, bitmap.height) > maxEdge;
    const isUploadable = (UPLOAD_IMAGE_TYPES as readonly string[]).includes(
      file.type,
    );
    const hasHdr = await fileHasHdrData(file);
    if (
      !needsResize &&
      file.size <= skipBelowBytes &&
      isUploadable &&
      !hasHdr
    ) {
      return file;
    }

    const { width, height } = fitWithin(bitmap.width, bitmap.height, maxEdge);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    // An sRGB canvas is the SDR flattening: drawing an HDR photo into it keeps
    // the base picture and drops the gain map, and `toBlob` writes no gain map.
    const ctx = canvas.getContext('2d', { colorSpace: 'srgb' });
    if (!ctx) throw new Error('Canvas is not available');
    // JPEG has no alpha: paint transparent PNG areas white, not black.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);

    const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
    if (!blob) throw new Error('Could not encode image');
    if (blob.size >= file.size && isUploadable && !needsResize && !hasHdr) {
      return file;
    }

    return new File([blob], toJpegName(file.name), {
      type: 'image/jpeg',
      lastModified: file.lastModified,
    });
  } finally {
    bitmap.close();
  }
}

/**
 * Validate a picked file, compress it, and check the result fits the upload.
 * Both upload widgets call this, so they accept and reject the same files.
 */
export async function prepareImageForUpload(
  file: File,
  compress: (file: File) => Promise<File> = compressImage,
): Promise<PrepareImageResult> {
  const pickable = (PICKABLE_IMAGE_TYPES as readonly string[]).includes(
    file.type,
  );
  if (!pickable) {
    return {
      ok: false,
      error: 'Invalid file type. Allowed: JPEG, PNG, WebP, GIF, HEIC.',
    };
  }
  if (file.size > MAX_ORIGINAL_BYTES) {
    return {
      ok: false,
      error: `File too large. Maximum size: ${formatMB(MAX_ORIGINAL_BYTES)}.`,
    };
  }

  let prepared: File;
  try {
    prepared = await compress(file);
  } catch {
    return {
      ok: false,
      error:
        "Couldn't read this photo. Try exporting it as a JPEG and uploading that.",
    };
  }

  if (!(UPLOAD_IMAGE_TYPES as readonly string[]).includes(prepared.type)) {
    return {
      ok: false,
      error:
        "Couldn't convert this photo. Try exporting it as a JPEG and uploading that.",
    };
  }
  if (prepared.size > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      error: `Image is still ${formatMB(prepared.size)} after shrinking (max ${formatMB(MAX_UPLOAD_BYTES)}).`,
    };
  }
  return { ok: true, file: prepared };
}
