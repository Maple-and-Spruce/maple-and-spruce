/**
 * Shrink an image in the browser before it is uploaded.
 *
 * Phone photos arrive at 3-5 MB and 4000+ px. Webflow serves CMS images
 * exactly as stored (no resizing, no format negotiation), so whatever we
 * upload is what every visitor downloads, and Webflow bills the site for
 * every byte. A 4 MB class photo on a card ~400 px wide was most of the
 * site's monthly bandwidth in Nov 2026.
 *
 * So the business portal resizes here, once, at upload:
 *   - `full`      1600 px on the long edge. Class pages, galleries, profiles.
 *   - `thumbnail`  800 px on the long edge. Class cards in listings
 *                  (2x for a ~400 px card on a retina screen).
 *
 * Output is JPEG for opaque images. Transparent images (logos, cut-outs)
 * keep their transparency as WebP, or PNG where WebP is not allowed or the
 * browser cannot encode it. GIFs pass through untouched so animation
 * survives.
 */

export interface ImageSizeSpec {
  /** Longest edge in pixels. Smaller images are never upscaled. */
  maxEdge: number;
  /** Lossy encoder quality, 0-1. */
  quality: number;
}

export const IMAGE_SIZES = {
  full: { maxEdge: 1600, quality: 0.82 },
  thumbnail: { maxEdge: 800, quality: 0.78 },
} as const satisfies Record<string, ImageSizeSpec>;

/**
 * Largest source file the portal accepts. The upload itself is far smaller
 * after resizing, so this only guards against something absurd (a RAW file,
 * a 100 MP scan) locking up the tab.
 */
export const MAX_SOURCE_IMAGE_BYTES = 25 * 1024 * 1024;

/**
 * An already-small JPEG/WebP at or under this size is uploaded as-is:
 * re-encoding it would only cost quality.
 */
const PASSTHROUGH_MAX_BYTES = 500 * 1024;

export interface PrepareImageOptions extends ImageSizeSpec {
  /**
   * Whether a transparent image may be encoded as WebP. Square's Catalog API
   * rejects WebP, so product uploads pass `false` and get PNG instead.
   */
  allowWebp?: boolean;
}

export interface PreparedImage {
  /** Base64 payload without the `data:` prefix, as the upload callables take it. */
  base64: string;
  contentType: string;
  width: number;
  height: number;
  /** Encoded size in bytes. */
  bytes: number;
}

/** Scale `width` x `height` down so the long edge is at most `maxEdge`. */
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

/** Read a Blob as base64 (no `data:` prefix). */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function passthrough(
  file: Blob,
  width: number,
  height: number,
): Promise<PreparedImage> {
  return {
    base64: await blobToBase64(file),
    contentType: file.type,
    width,
    height,
    bytes: file.size,
  };
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error(`Could not encode ${type}`)),
      type,
      quality,
    );
  });
}

/** True if any pixel in the drawn canvas is not fully opaque. */
function hasTransparency(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): boolean {
  const { data } = ctx.getImageData(0, 0, width, height);
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) return true;
  }
  return false;
}

/**
 * Resize and re-encode one image for upload. See the file header for the
 * format rules.
 */
export async function prepareImage(
  file: Blob,
  options: PrepareImageOptions,
): Promise<PreparedImage> {
  const { maxEdge, quality, allowWebp = true } = options;

  // createImageBitmap applies EXIF orientation by default, so a portrait
  // phone photo stays upright once the orientation tag is gone.
  const bitmap = await createImageBitmap(file);
  try {
    const source = { width: bitmap.width, height: bitmap.height };

    // Animated GIFs would lose every frame but the first.
    if (file.type === 'image/gif') {
      return await passthrough(file, source.width, source.height);
    }

    const target = fitWithin(source.width, source.height, maxEdge);
    const needsResize =
      target.width !== source.width || target.height !== source.height;
    const isCompactLossy =
      (file.type === 'image/jpeg' ||
        (file.type === 'image/webp' && allowWebp)) &&
      file.size <= PASSTHROUGH_MAX_BYTES;
    if (!needsResize && isCompactLossy) {
      return await passthrough(file, source.width, source.height);
    }

    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, target.width, target.height);

    const mayHaveAlpha =
      file.type === 'image/png' || file.type === 'image/webp';
    const transparent =
      mayHaveAlpha && hasTransparency(ctx, target.width, target.height);

    let blob: Blob;
    if (!transparent) {
      blob = await canvasToBlob(canvas, 'image/jpeg', quality);
    } else {
      // Browsers that cannot encode WebP silently hand back PNG, so the
      // returned type is checked rather than trusted.
      const webp = allowWebp
        ? await canvasToBlob(canvas, 'image/webp', quality)
        : undefined;
      blob =
        webp && webp.type === 'image/webp'
          ? webp
          : await canvasToBlob(canvas, 'image/png');
    }

    // A small image already well compressed can come out bigger. Keep the
    // original then, as long as it needed no resizing.
    if (!needsResize && blob.size >= file.size) {
      return await passthrough(file, source.width, source.height);
    }

    return {
      base64: await blobToBase64(blob),
      contentType: blob.type,
      width: target.width,
      height: target.height,
      bytes: blob.size,
    };
  } finally {
    bitmap.close();
  }
}

export interface PreparedImageSet {
  full: PreparedImage;
  thumbnail: PreparedImage;
}

/** The full-size upload plus a card-sized thumbnail, from one source file. */
export async function prepareImageWithThumbnail(
  file: Blob,
  options: Pick<PrepareImageOptions, 'allowWebp'> = {},
): Promise<PreparedImageSet> {
  const full = await prepareImage(file, { ...IMAGE_SIZES.full, ...options });
  const thumbnail = await prepareImage(file, {
    ...IMAGE_SIZES.thumbnail,
    ...options,
  });
  return { full, thumbnail };
}
