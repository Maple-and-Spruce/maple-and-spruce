import { blur, type Mask, type Raster } from './raster';

export type ShadowKind = 'flat' | 'standing' | 'none';

/** The metal whose bluish window reflections should be brought back to its own colour. */
export type Glare = 'none' | 'copper' | 'silver';

export interface StudioOptions {
  /** Multiplies light. 1 leaves the photo as it was. */
  brightness: number;
  /** -1 cooler to 1 warmer. */
  warmth: number;
  glare: Glare;
  shadow: ShadowKind;
  /** 0 to 1. */
  shadowStrength: number;
  background: 'paper' | 'white';
  /** `trim` centres the piece with an even margin; `original` keeps the photo's framing. */
  framing: 'trim' | 'original';
}

export const DEFAULT_OPTIONS: StudioOptions = {
  brightness: 1.15,
  warmth: 0,
  glare: 'none',
  shadow: 'flat',
  shadowStrength: 0.6,
  background: 'paper',
  framing: 'trim',
};

export interface StudioImages {
  /** The finished photo, opaque. */
  photo: Raster;
  /** The same frame with a clear background and no shadow. */
  cutout: Raster;
}

interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Longest side of the piece itself. */
  piece: number;
}

const MARGIN = 0.09;

/** Works out the crop, in photo pixels. Null when nothing is selected. */
export function studioFrame(
  photo: { width: number; height: number },
  mask: Mask,
  framing: StudioOptions['framing'],
): Frame | null {
  let x0 = mask.width;
  let y0 = mask.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) {
      if (mask.data[y * mask.width + x] < 128) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  if (x1 < 0) return null;
  const s = photo.width / mask.width;
  const piece = Math.max(x1 - x0 + 1, y1 - y0 + 1) * s;
  if (framing === 'original') {
    return { x: 0, y: 0, width: photo.width, height: photo.height, piece };
  }
  const margin = Math.round(piece * MARGIN);
  // A piece that runs off the photo has to run off the crop too.
  const left = x0 <= 1 ? 0 : Math.round(x0 * s) - margin;
  const top = y0 <= 1 ? 0 : Math.round(y0 * s) - margin;
  const right =
    x1 >= mask.width - 2 ? photo.width : Math.round((x1 + 1) * s) + margin;
  const bottom =
    y1 >= mask.height - 2 ? photo.height : Math.round((y1 + 1) * s) + margin;
  return { x: left, y: top, width: right - left, height: bottom - top, piece };
}

function sampler(
  data: ArrayLike<number>,
  width: number,
  height: number,
): (x: number, y: number) => number {
  return (x, y) => {
    const fx = x - 0.5;
    const fy = y - 0.5;
    if (fx <= -1 || fy <= -1 || fx >= width || fy >= height) return 0;
    const cx = Math.max(0, Math.min(width - 1, fx));
    const cy = Math.max(0, Math.min(height - 1, fy));
    const ix = Math.floor(cx);
    const iy = Math.floor(cy);
    const ax = cx - ix;
    const ay = cy - iy;
    const i = iy * width + ix;
    const r = ix + 1 < width ? 1 : 0;
    const d = iy + 1 < height ? width : 0;
    return (
      (data[i] * (1 - ax) + data[i + r] * ax) * (1 - ay) +
      (data[i + d] * (1 - ax) + data[i + d + r] * ax) * ay
    );
  };
}

/**
 * Edge pixels still hold some of the table's colour. Replace it with the
 * colour of the nearest pixel that is safely inside the piece.
 */
function removeFringe(
  rgb: Float32Array,
  alpha: Float32Array,
  w: number,
  h: number,
): void {
  const nearest = new Int32Array(w * h).fill(-1);
  let ring: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (alpha[i] < 0.97) continue;
      const edge =
        (x > 0 && alpha[i - 1] < 0.97) ||
        (x < w - 1 && alpha[i + 1] < 0.97) ||
        (y > 0 && alpha[i - w] < 0.97) ||
        (y < h - 1 && alpha[i + w] < 0.97);
      if (edge) continue;
      nearest[i] = i;
      ring.push(i);
    }
  }
  for (let step = 0; step < 8 && ring.length; step++) {
    const next: number[] = [];
    for (const i of ring) {
      const x = i % w;
      for (const j of [
        x > 0 ? i - 1 : -1,
        x < w - 1 ? i + 1 : -1,
        i - w,
        i + w,
      ]) {
        if (j < 0 || j >= w * h || nearest[j] >= 0 || alpha[j] <= 0) continue;
        nearest[j] = nearest[i];
        next.push(j);
      }
    }
    ring = next;
    for (const j of ring) {
      const mix = step === 0 ? 0.45 : 1;
      for (let c = 0; c < 3; c++) {
        rgb[j * 3 + c] += (rgb[nearest[j] * 3 + c] - rgb[j * 3 + c]) * mix;
      }
    }
  }
}

/** Red, green and blue of each metal, relative to its brightness. */
const METAL: Record<Exclude<Glare, 'none'>, [number, number, number]> = {
  copper: [1.17, 0.94, 0.86],
  silver: [1, 1, 1],
};

/** Recolours only what has turned bluish, keeping its light and dark. */
export function removeGlare(rgb: Float32Array, glare: Glare): void {
  if (glare === 'none') return;
  const metal = METAL[glare];
  for (let i = 0; i < rgb.length; i += 3) {
    const g = rgb[i + 1];
    const tint = Math.max(
      0,
      Math.min(1, (rgb[i + 2] - g * 0.92) / (g * 0.12 + 2)),
    );
    if (!tint) continue;
    const light = 0.299 * rgb[i] + 0.587 * g + 0.114 * rgb[i + 2];
    // Black cord and deep shadow have hardly any colour to correct.
    const mix = tint * Math.max(0, Math.min(1, (light - 45) / 30));
    for (let c = 0; c < 3; c++) {
      rgb[i + c] += (Math.min(255, light * metal[c]) - rgb[i + c]) * mix;
    }
  }
}

/** Per-channel curve: light and warmth in linear light, highlights eased off. */
export function toneCurve(gain: number): Float32Array {
  return Float32Array.from({ length: 256 }, (_, v) => {
    let light = (v / 255) ** 2.2 * gain;
    light /= 1 + Math.max(0, light - 0.75) * 0.6;
    const out = Math.min(1, light) ** (1 / 2.2);
    return (
      255 *
      Math.max(0, Math.min(1, out + 0.02 * Math.sin((out - 0.5) * 2 * Math.PI)))
    );
  });
}

/** Brightness that brings the piece's lighter tones up to a studio level. */
export function suggestBrightness(photo: Raster, mask: Mask): number {
  const counts = new Uint32Array(256);
  let total = 0;
  const s = photo.width / mask.width;
  for (let y = 0; y < mask.height; y += 2) {
    for (let x = 0; x < mask.width; x += 2) {
      if (mask.data[y * mask.width + x] < 250) continue;
      const i = (Math.floor(y * s) * photo.width + Math.floor(x * s)) * 4;
      const { data } = photo;
      counts[
        Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])
      ]++;
      total++;
    }
  }
  if (!total) return DEFAULT_OPTIONS.brightness;
  let seen = 0;
  let level = 255;
  while (level > 1 && seen + counts[level] < total * 0.1)
    seen += counts[level--];
  const gain = (205 / level) ** 2.2;
  return Math.round(Math.max(1, Math.min(1.5, gain)) * 20) / 20;
}

/** Shadow darkness per pixel at a reduced size: 0 none, 1 black. */
function castShadow(
  alpha: Float32Array,
  w: number,
  h: number,
  unit: number,
  options: StudioOptions,
): Float32Array {
  const out = new Float32Array(w * h);
  if (options.shadow === 'none') return out;
  let caster = alpha;
  // [right, down, softness, darkness], in thousandths of the piece.
  let layers = [
    [1.5, 2, 1.8, 0.55],
    [5, 6, 6, 0.4],
    [10, 13, 18, 0.27],
  ];
  if (options.shadow === 'standing') {
    // Only the part near the table touches it, so only that part casts.
    caster = new Float32Array(w * h);
    const reach = Math.round(unit * 110);
    for (let x = 0; x < w; x++) {
      let foot = h - 1;
      while (foot >= 0 && alpha[foot * w + x] < 0.5) foot--;
      for (let y = Math.max(0, foot - reach); y <= foot; y++) {
        caster[y * w + x] = alpha[y * w + x];
      }
    }
    layers = [
      [1.5, 3, 4, 0.6],
      [10, 8, 15, 0.42],
      [32, 10, 42, 0.36],
    ];
  }
  const lit = new Float32Array(w * h).fill(1);
  for (const [dx, dy, soft, dark] of layers) {
    const spread = blur(caster, w, h, soft * unit);
    const at = sampler(spread, w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        lit[y * w + x] *=
          1 -
          at(x + 0.5 - dx * unit, y + 0.5 - dy * unit) *
            dark *
            options.shadowStrength;
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = 1 - lit[i];
  return out;
}

/** Places the selected piece on a studio background. Null when nothing is selected. */
export function renderStudio(
  photo: Raster,
  mask: Mask,
  options: StudioOptions,
): StudioImages | null {
  const frame = studioFrame(photo, mask, options.framing);
  if (!frame) return null;
  const { width: w, height: h } = frame;
  const toMask = mask.width / photo.width;
  const maskAt = sampler(mask.data, mask.width, mask.height);

  const alpha = new Float32Array(w * h);
  const rgb = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const py = Math.max(0, Math.min(photo.height - 1, y + frame.y));
    for (let x = 0; x < w; x++) {
      const px = Math.max(0, Math.min(photo.width - 1, x + frame.x));
      const i = y * w + x;
      alpha[i] =
        maskAt((x + frame.x + 0.5) * toMask, (y + frame.y + 0.5) * toMask) /
        255;
      const p = (py * photo.width + px) * 4;
      rgb[i * 3] = photo.data[p];
      rgb[i * 3 + 1] = photo.data[p + 1];
      rgb[i * 3 + 2] = photo.data[p + 2];
    }
  }
  removeFringe(rgb, alpha, w, h);
  removeGlare(rgb, options.glare);

  // Shadows are soft, so work them out small and scale up.
  const small = Math.min(1, 800 / Math.max(w, h));
  const sw = Math.max(1, Math.round(w * small));
  const sh = Math.max(1, Math.round(h * small));
  const alphaAt = sampler(alpha, w, h);
  const tiny = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      tiny[y * sw + x] = alphaAt(((x + 0.5) * w) / sw, ((y + 0.5) * h) / sh);
    }
  }
  const shadowAt = sampler(
    castShadow(tiny, sw, sh, (frame.piece * small) / 1000, options),
    sw,
    sh,
  );

  const curves = [1 + options.warmth * 0.18, 1, 1 - options.warmth * 0.18].map(
    (g) => toneCurve(options.brightness * g),
  );
  const paper = options.background === 'paper';
  // A trace of grain hides the bands that a very gentle gradient leaves in 8 bits.
  let seed = 1;
  const grain = (): number => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647 - 0.5;
  };
  const image = (): Raster => ({
    width: w,
    height: h,
    data: new Uint8ClampedArray(w * h * 4),
  });
  const result = { photo: image(), cutout: image() };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const a = alpha[i];
      const fall = paper ? (x / w + 1 - y / h) / 2 : 1;
      const shade = shadowAt(((x + 0.5) * sw) / w, ((y + 0.5) * sh) / h);
      const speck = paper || shade > 0.001 ? grain() * 1.4 : 0;
      for (let c = 0; c < 3; c++) {
        const base = paper ? 238.4 - c * 0.9 + fall * (10.2 + c * 0.6) : 255;
        const ground = base * (1 - shade * (1 - c * 0.04)) + speck;
        const tone =
          curves[c][Math.max(0, Math.min(255, Math.round(rgb[i * 3 + c])))];
        result.photo.data[i * 4 + c] = tone * a + ground * (1 - a);
        result.cutout.data[i * 4 + c] = tone;
      }
      result.photo.data[i * 4 + 3] = 255;
      result.cutout.data[i * 4 + 3] = a * 255;
    }
  }
  return result;
}
