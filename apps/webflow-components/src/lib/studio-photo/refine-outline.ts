import { minCut } from './min-cut';
import { buildPalette, cost, type Palette } from './palette';
import {
  blur,
  createMask,
  distanceWhere,
  fillPolygon,
  type Mask,
  type Point,
  type Raster,
} from './raster';

const TILE = 48;
const SMOOTHNESS = 18;
/** How far past the search band to look for examples of the background. */
const BACKDROP = 40;

/**
 * Turns a rough hand-drawn outline into a mask that follows the real edge.
 *
 * Pixels more than `reach` from the line keep the side they were drawn on.
 * Inside that band, each pixel is compared with colours sampled nearby on
 * both sides, and a minimum cut picks the cleanest border. Sampling nearby
 * matters: copper on wood is only separable a small patch at a time.
 */
export function refineOutline(
  image: Raster,
  outline: readonly Point[],
  reach: number,
): Mask {
  const out = createMask(image.width, image.height);
  if (outline.length < 3) return out;
  const pad = Math.ceil(reach + BACKDROP + 2);
  const xs = outline.map((p) => p.x);
  const ys = outline.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - pad);
  const y0 = Math.max(0, Math.floor(Math.min(...ys)) - pad);
  const x1 = Math.min(image.width, Math.ceil(Math.max(...xs)) + pad);
  const y1 = Math.min(image.height, Math.ceil(Math.max(...ys)) + pad);
  const w = x1 - x0;
  const h = y1 - y0;
  if (w <= 0 || h <= 0) return out;

  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const row = ((y + y0) * image.width + x0) * 4;
    rgba.set(image.data.subarray(row, row + w * 4), y * w * 4);
  }
  const drawn = createMask(w, h);
  fillPolygon(
    drawn,
    outline.map((p) => ({ x: p.x - x0, y: p.y - y0 })),
  );
  const toOutside = distanceWhere(w, h, (i) => drawn.data[i] === 0);
  const toInside = distanceWhere(w, h, (i) => drawn.data[i] !== 0);

  // Sort samples into tiles, surest first, so each patch learns its own colours.
  const cols = Math.ceil(w / TILE);
  const rows = Math.ceil(h / TILE);
  const bucket = (): number[][] =>
    Array.from({ length: cols * rows }, () => []);
  const sure = bucket();
  const likely = bucket();
  const back = bucket();
  const nodeOf = new Int32Array(w * h).fill(-1);
  const pixels: number[] = [];
  for (let i = 0; i < w * h; i++) {
    const tile =
      Math.floor(Math.floor(i / w) / TILE) * cols + Math.floor((i % w) / TILE);
    if (drawn.data[i]) {
      if (toOutside[i] > reach) sure[tile].push(i);
      else if (toOutside[i] > reach / 2) likely[tile].push(i);
    } else if (toInside[i] > reach && toInside[i] < reach + BACKDROP) {
      back[tile].push(i);
    }
    if (Math.max(toOutside[i], toInside[i]) <= reach) {
      nodeOf[i] = pixels.length;
      pixels.push(i);
    }
  }
  const around = (from: number[][], tile: number, radius: number): number[] => {
    const tx = tile % cols;
    const ty = Math.floor(tile / cols);
    const found: number[] = [];
    for (
      let y = Math.max(0, ty - radius);
      y <= Math.min(rows - 1, ty + radius);
      y++
    ) {
      for (
        let x = Math.max(0, tx - radius);
        x <= Math.min(cols - 1, tx + radius);
        x++
      ) {
        for (const i of from[y * cols + x]) found.push(i);
      }
    }
    return found;
  };
  const palettes = new Map<number, [Palette | null, Palette | null]>();
  const paletteFor = (tile: number): [Palette | null, Palette | null] => {
    let pair = palettes.get(tile);
    if (!pair) {
      let piece = around(sure, tile, 1);
      // Thin parts have no sure middle, so settle for "probably inside".
      if (piece.length < 60) piece = piece.concat(around(likely, tile, 1));
      if (piece.length < 20)
        piece = around(sure, tile, 4).concat(around(likely, tile, 4));
      let backdrop = around(back, tile, 1);
      if (backdrop.length < 20) backdrop = around(back, tile, 4);
      pair = [buildPalette(rgba, piece), buildPalette(rgba, backdrop)];
      palettes.set(tile, pair);
    }
    return pair;
  };

  const offsets = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1];
  const dx = [-1, 0, 1, -1, 1, -1, 0, 1];
  const difference = (a: number, b: number): number =>
    (rgba[a * 4] - rgba[b * 4]) ** 2 +
    (rgba[a * 4 + 1] - rgba[b * 4 + 1]) ** 2 +
    (rgba[a * 4 + 2] - rgba[b * 4 + 2]) ** 2;
  const neighbour = (i: number, k: number): number => {
    const x = (i % w) + dx[k];
    const j = i + offsets[k];
    return x < 0 || x >= w || j < 0 || j >= w * h ? -1 : j;
  };
  let total = 0;
  let pairs = 0;
  for (const i of pixels) {
    for (let k = 4; k < 8; k++) {
      const j = neighbour(i, k);
      if (j < 0) continue;
      total += difference(i, j);
      pairs++;
    }
  }
  const beta = 1 / (2 * Math.max(1, total / Math.max(1, pairs)));

  const neighbours = new Int32Array(pixels.length * 8).fill(-1);
  const capacity = new Float32Array(pixels.length * 8);
  const terminal = new Float32Array(pixels.length);
  pixels.forEach((i, node) => {
    const tile =
      Math.floor(Math.floor(i / w) / TILE) * cols + Math.floor((i % w) / TILE);
    const [piece, backdrop] = paletteFor(tile);
    const p = i * 4;
    const side = drawn.data[i] ? toOutside[i] : -toInside[i];
    let lean = side / reach; // a slight trust in the drawn line breaks ties
    if (piece && backdrop) {
      const evidence =
        cost(backdrop, rgba[p], rgba[p + 1], rgba[p + 2]) -
        cost(piece, rgba[p], rgba[p + 1], rgba[p + 2]);
      lean += Math.max(-12, Math.min(12, evidence));
    } else {
      lean = side * 12;
    }
    for (let k = 0; k < 8; k++) {
      const j = neighbour(i, k);
      if (j < 0) continue;
      const diagonal = dx[k] !== 0 && Math.abs(offsets[k]) !== 1;
      const weight =
        (SMOOTHNESS * Math.exp(-beta * difference(i, j))) /
        (diagonal ? Math.SQRT2 : 1);
      if (nodeOf[j] >= 0) {
        neighbours[node * 8 + k] = nodeOf[j];
        capacity[node * 8 + k] = weight;
      } else {
        lean += drawn.data[j] ? weight : -weight;
      }
    }
    terminal[node] = lean;
  });
  const kept = minCut({ neighbours, capacity, terminal });

  const soft = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    soft[i] = nodeOf[i] >= 0 ? kept[nodeOf[i]] : drawn.data[i] ? 1 : 0;
  }
  // Round off pixel stairs, then pull the edge in slightly to drop the fringe.
  const smooth = blur(soft, w, h, 1.2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = (smooth[y * w + x] - 0.5) * 2.2 + 0.42;
      out.data[(y + y0) * out.width + x + x0] = Math.round(
        Math.max(0, Math.min(1, v)) * 255,
      );
    }
  }
  return out;
}
