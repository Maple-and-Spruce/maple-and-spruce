import { blur, distanceWhere, type Mask, type Raster } from './raster';
import {
  studioFrame,
  type StudioImages,
  type StudioOptions,
} from './render-studio';

/** Terms of a gentle curved surface: light across a sheet of paper never does more. */
const TERMS = 6;
const terms = (x: number, y: number): number[] => [
  1,
  x,
  y,
  x * x,
  x * y,
  y * y,
];

/** Solves a small set of equations by elimination. Null when there is no single answer. */
function solve(matrix: number[][], values: number[]): number[] | null {
  const m = matrix.map((row, i) => [...row, values[i]]);
  for (let c = 0; c < TERMS; c++) {
    let pivot = c;
    for (let r = c + 1; r < TERMS; r++)
      if (Math.abs(m[r][c]) > Math.abs(m[pivot][c])) pivot = r;
    if (Math.abs(m[pivot][c]) < 1e-9) return null;
    [m[c], m[pivot]] = [m[pivot], m[c]];
    for (let r = 0; r < TERMS; r++) {
      if (r === c) continue;
      const k = m[r][c] / m[c][c];
      for (let j = c; j <= TERMS; j++) m[r][j] -= k * m[c][j];
    }
  }
  return m.map((row, i) => row[TERMS] / row[i]);
}

interface Sample {
  at: number[];
  rgb: [number, number, number];
}

function fitSurface(samples: readonly Sample[]): number[][] | null {
  const matrix = Array.from({ length: TERMS }, () =>
    new Array<number>(TERMS).fill(0),
  );
  const values = [0, 1, 2].map(() => new Array<number>(TERMS).fill(0));
  for (const { at, rgb } of samples) {
    for (let i = 0; i < TERMS; i++) {
      for (let j = 0; j < TERMS; j++) matrix[i][j] += at[i] * at[j];
      for (let c = 0; c < 3; c++) values[c][i] += at[i] * Math.log(rgb[c]);
    }
  }
  const fits = values.map((v) => solve(matrix, v));
  return fits.every((f) => f !== null) ? (fits as number[][]) : null;
}

/**
 * Learns how the light falls across the paper around the marked area. Starts
 * from the paper just outside the line, then keeps adding whatever agrees with
 * it, so pencil lines, table and the piece itself are left out.
 */
function readPaper(
  photo: Raster,
  area: Mask,
): ((x: number, y: number) => number[]) | null {
  const { width: mw, height: mh } = area;
  const s = photo.width / mw;
  const outside = distanceWhere(mw, mh, (i) => area.data[i] > 127);
  const side = Math.max(mw, mh);
  const sample = (x: number, y: number): Sample | null => {
    const px = Math.min(photo.width - 1, Math.floor((x + 0.5) * s));
    const py = Math.min(photo.height - 1, Math.floor((y + 0.5) * s));
    const i = (py * photo.width + px) * 4;
    const rgb: [number, number, number] = [
      photo.data[i],
      photo.data[i + 1],
      photo.data[i + 2],
    ];
    if (Math.min(...rgb) < 8) return null;
    return { at: terms(x / side - 0.5, y / side - 0.5), rgb };
  };
  const near: Sample[] = [];
  const all: Sample[] = [];
  const step = Math.max(2, Math.round(side / 350));
  for (let y = 0; y < mh; y += step) {
    for (let x = 0; x < mw; x += step) {
      const d = outside[y * mw + x];
      if (d > side * 0.18) continue;
      const found = sample(x, y);
      if (!found) continue;
      all.push(found);
      if (d > 0 && d < side * 0.05) near.push(found);
    }
  }
  if (near.length < 30) return null;
  const middle = [0, 1, 2].map((c) => {
    const sorted = near.map((n) => n.rgb[c]).sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length * 0.6)];
  });
  let used = near.filter(({ rgb }) =>
    rgb.every((v, c) => Math.abs(v / middle[c] - 1) < 0.15),
  );
  let surface: number[][] | null = null;
  for (const slack of [0.1, 0.07, 0.05, 0.04, 0.035]) {
    if (used.length < 30) break;
    const next = fitSurface(used);
    if (!next) break;
    surface = next;
    used = all.filter(({ at, rgb }) =>
      rgb.every((v, c) => {
        const paper = Math.exp(
          at.reduce((sum, t, i) => sum + t * next[c][i], 0),
        );
        return Math.abs(v / paper - 1) < slack;
      }),
    );
  }
  if (!surface) return null;
  const fit = surface;
  return (x, y) => {
    const at = terms(x / s / side - 0.5, y / s / side - 0.5);
    return fit.map((f) =>
      Math.exp(at.reduce((sum, t, i) => sum + t * f[i], 0)),
    );
  };
}

/** How far a tone may be from the paper and still be treated as bare paper. */
const GRAIN = 0.035;

/**
 * For pieces photographed on plain paper, see-through ones included. Nothing is
 * cut out: the marked area keeps its glass, reflections and real shadows, and
 * the paper under it is evened out to match the clean paper around it.
 */
export function cleanPaper(
  photo: Raster,
  area: Mask,
  options: StudioOptions,
): StudioImages | null {
  const frame = studioFrame(photo, area, options.framing);
  const paperAt = readPaper(photo, area);
  if (!frame || !paperAt) return null;
  const { width: w, height: h } = frame;
  const s = photo.width / area.width;
  const inside = distanceWhere(
    area.width,
    area.height,
    (i) => area.data[i] < 128,
  );
  const fade = Math.max(area.width, area.height) * 0.02;
  const keep = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const mx = Math.floor((x + frame.x) / s);
      const my = Math.floor((y + frame.y) / s);
      if (mx < 0 || my < 0 || mx >= area.width || my >= area.height) continue;
      keep[y * w + x] = Math.min(1, inside[my * area.width + mx] / fade);
    }
  }
  const soft = blur(keep, w, h, 1.5 * s);
  const image = (): Raster => ({
    width: w,
    height: h,
    data: new Uint8ClampedArray(w * h * 4),
  });
  const result = { photo: image(), cutout: image() };
  // Brighter means the darks are lifted, darker means the glass stands out more.
  const depth = 1.6 / options.brightness;
  const warm = [1 + options.warmth * 0.12, 1, 1 - options.warmth * 0.12];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const fall = options.background === 'paper' ? (x / w + 1 - y / h) / 2 : 1;
      const px = Math.max(0, Math.min(photo.width - 1, x + frame.x));
      const py = Math.max(0, Math.min(photo.height - 1, y + frame.y));
      const p = (py * photo.width + px) * 4;
      const paper = soft[i] > 0 ? paperAt(px, py) : [1, 1, 1];
      let strongest = 0;
      const tones = [0, 1, 2].map((c) => {
        const ratio = photo.data[p + c] / paper[c];
        strongest = Math.max(strongest, Math.abs(ratio - 1));
        return ratio;
      });
      // Fade the paper's own grain out, and keep anything more than that.
      const real =
        Math.max(0, Math.min(1, (strongest - GRAIN) / GRAIN)) * soft[i];
      for (let c = 0; c < 3; c++) {
        const ground =
          options.background === 'paper'
            ? 238.4 - c * 0.9 + fall * (10.2 + c * 0.6)
            : 255;
        // Shine is squeezed in above the paper's white, so its texture is not lost.
        const tone =
          tones[c] < 1
            ? ground * tones[c] ** depth * warm[c]
            : ground + (255 - ground) * (1 - Math.exp((1 - tones[c]) * 5));
        result.photo.data[i * 4 + c] = ground + (tone - ground) * real;
        result.cutout.data[i * 4 + c] = tone;
      }
      result.photo.data[i * 4 + 3] = 255;
      result.cutout.data[i * 4 + 3] = real * 255;
    }
  }
  return result;
}
