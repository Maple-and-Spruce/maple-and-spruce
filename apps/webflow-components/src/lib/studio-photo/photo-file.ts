/** Browser side of the studio photo tool: opening photos and saving results. */
import type { Raster } from './raster';

/** Tracing works on a copy this size, which keeps edge fitting quick. */
const WORK_SIDE = 1400;
/** The finished photo is no larger than this, for phones with little memory. */
const PHOTO_SIDE = 2400;

export interface Photo {
  name: string;
  full: Raster;
  work: Raster;
}

function toCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser cannot edit pictures.');
  ctx.imageSmoothingQuality = 'high';
  // See-through pictures would otherwise turn black.
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

function pixels(canvas: HTMLCanvasElement): Raster {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot edit pictures.');
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

export async function loadPhoto(file: File): Promise<Photo> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error(
        'This browser could not open that photo. If it came from an iPhone (HEIC), save it as a JPG and try again.',
      );
    }
    const longest = Math.max(img.naturalWidth, img.naturalHeight);
    const sized = (side: number): HTMLCanvasElement => {
      const s = Math.min(1, side / longest);
      return toCanvas(
        img,
        Math.round(img.naturalWidth * s),
        Math.round(img.naturalHeight * s),
      );
    };
    return {
      name: file.name.replace(/\.[^.]+$/, '') || 'photo',
      full: pixels(sized(PHOTO_SIDE)),
      work: pixels(sized(WORK_SIDE)),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function rasterCanvas(raster: Raster): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = raster.width;
  canvas.height = raster.height;
  canvas
    .getContext('2d')
    ?.putImageData(
      new ImageData(
        new Uint8ClampedArray(raster.data),
        raster.width,
        raster.height,
      ),
      0,
      0,
    );
  return canvas;
}

export function save(
  raster: Raster,
  name: string,
  type: 'image/png' | 'image/jpeg',
): void {
  rasterCanvas(raster).toBlob(
    (blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    type,
    0.93,
  );
}
