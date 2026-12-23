import { buildPalette, cost } from './palette';
import type { Point, Raster } from './raster';

/** Even samples, about one per pixel, along a smooth curve through the clicks. */
export function smoothPath(points: readonly Point[]): Point[] {
  if (points.length < 2) return points.slice();
  const out: Point[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const p0 = points[i - 1] ?? { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y };
    const p3 = points[i + 2] ?? { x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y };
    const n = Math.max(1, Math.round(Math.hypot(p2.x - p1.x, p2.y - p1.y)));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const at = (a: number, b: number, c: number, d: number): number =>
        0.5 *
        (2 * b +
          (c - a) * t +
          (2 * a - 5 * b + 4 * c - d) * t * t +
          (3 * b - a - 3 * c + d) * t ** 3);
      out.push({
        x: at(p0.x, p1.x, p2.x, p3.x),
        y: at(p0.y, p1.y, p2.y, p3.y),
      });
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/** Evens out hand wobble. Wider wires bend less sharply, so they can take more. */
function steady(path: readonly Point[], wireWidth: number): Point[] {
  const sigma = Math.min(6, wireWidth * 0.55);
  const span = Math.ceil(sigma * 2.5);
  return path.map((_, i) => {
    // Shrinks evenly toward the ends so the tips stay where they were put.
    const half = Math.min(span, i, path.length - 1 - i);
    let x = 0;
    let y = 0;
    let total = 0;
    for (let k = -half; k <= half; k++) {
      const weight = Math.exp(-(k * k) / (2 * sigma * sigma));
      x += path[i + k].x * weight;
      y += path[i + k].y * weight;
      total += weight;
    }
    return { x: x / total, y: y / total };
  });
}

type Score = (at: Point, normal: Point, offset: number) => number;

/** For thin wires: stands out from what is on both sides of it, light or dark. */
function ridgeScore({ width, height, data }: Raster, wireWidth: number): Score {
  const sample = (x: number, y: number, c: number): number => {
    const fx = Math.max(0, Math.min(width - 1.001, x - 0.5));
    const fy = Math.max(0, Math.min(height - 1.001, y - 0.5));
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const ax = fx - ix;
    const ay = fy - iy;
    const i = (iy * width + ix) * 4 + c;
    const right = ix + 1 < width ? 4 : 0;
    const down = iy + 1 < height ? width * 4 : 0;
    return (
      (data[i] * (1 - ax) + data[i + right] * ax) * (1 - ay) +
      (data[i + down] * (1 - ax) + data[i + down + right] * ax) * ay
    );
  };
  const shoulder = wireWidth / 2 + 1.5;
  return (p, normal, offset) => {
    let left = 0;
    let right = 0;
    for (let c = 0; c < 3; c++) {
      const at = (o: number): number =>
        sample(p.x + normal.x * o, p.y + normal.y * o, c);
      const mid = at(offset);
      left += (mid - at(offset - shoulder)) ** 2;
      right += (mid - at(offset + shoulder)) ** 2;
    }
    return Math.sqrt(Math.min(left, right));
  };
}

/** Wires at least this wide are matched by colour instead of as a thin line. */
const WIDE = 6;
/** Colours are learned from this many steps either side, since the table changes. */
const STRETCH = 45;

/**
 * For thicker wires: the wire has streaks and shading of its own, so compare
 * colours from the middle of the rough line with colours from the table beside
 * it, and look for the position with wire across it and table on both sides.
 */
function colourScore(
  image: Raster,
  path: readonly Point[],
  normals: readonly Point[],
  wireWidth: number,
  reach: number,
): Score {
  const { width, height, data } = image;
  const pixel = (p: Point, normal: Point, offset: number): number => {
    const x = Math.max(
      0,
      Math.min(width - 1, Math.floor(p.x + normal.x * offset)),
    );
    const y = Math.max(
      0,
      Math.min(height - 1, Math.floor(p.y + normal.y * offset)),
    );
    return y * width + x;
  };
  const indexOf = new Map(path.map((p, i) => [p, i]));
  const scorers = new Map<number, (i: number) => number>();
  const evidenceNear = (at: number): ((i: number) => number) => {
    const block = Math.floor(at / STRETCH);
    const known = scorers.get(block);
    if (known) return known;
    const wire: number[] = [];
    const table: number[] = [];
    const last = Math.min(path.length, (block + 2) * STRETCH);
    for (let i = Math.max(0, (block - 1) * STRETCH); i < last; i++) {
      const core = Math.max(1, wireWidth / 2 - reach * 0.5);
      for (let o = -core; o <= core; o++)
        wire.push(pixel(path[i], normals[i], o));
      for (let o = wireWidth / 2 + reach; o < wireWidth / 2 + reach + 8; o++) {
        table.push(
          pixel(path[i], normals[i], o),
          pixel(path[i], normals[i], -o),
        );
      }
    }
    const wirePalette = buildPalette(data, wire);
    const tablePalette = buildPalette(data, table);
    const seen = new Map<number, number>();
    const evidence = (i: number): number => {
      let v = seen.get(i);
      if (v === undefined) {
        const [r, g, b] = data.subarray(i * 4, i * 4 + 3);
        const gap =
          wirePalette && tablePalette
            ? cost(tablePalette, r, g, b) - cost(wirePalette, r, g, b)
            : 0;
        v = Math.max(-4, Math.min(4, gap));
        seen.set(i, v);
      }
      return v;
    };
    scorers.set(block, evidence);
    return evidence;
  };
  const inside = [-0.8, -0.5, -0.2, 0.2, 0.5, 0.8].map(
    (k) => (k * wireWidth) / 2,
  );
  const outside = [1, 2.5].flatMap((k) => [
    -(wireWidth / 2 + k),
    wireWidth / 2 + k,
  ]);
  return (p, normal, offset) => {
    const evidence = evidenceNear(indexOf.get(p) ?? 0);
    const mean = (offsets: number[]): number =>
      offsets.reduce(
        (sum, o) => sum + evidence(pixel(p, normal, offset + o)),
        0,
      ) / offsets.length;
    return 12 * (mean(inside) - mean(outside));
  };
}

/**
 * Slides a rough line onto the wire beside it.
 *
 * At each step it looks up to `reach` pixels to either side for the wire and
 * picks the best continuous route (so one scratch in the table cannot pull it away).
 */
export function traceWire(
  image: Raster,
  clicks: readonly Point[],
  wireWidth: number,
  reach: number,
): Point[] {
  const path = smoothPath(clicks);
  if (path.length < 3 || reach <= 0) return path;
  const step = 0.5;
  const half = Math.round(reach / step);
  const choices = 2 * half + 1;
  const n = path.length;
  const normals = path.map((_, i) => {
    const a = path[Math.max(0, i - 3)];
    const b = path[Math.min(n - 1, i + 3)];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
  });
  const fit =
    wireWidth >= WIDE
      ? colourScore(image, path, normals, wireWidth, reach)
      : ridgeScore(image, wireWidth);
  const raw = new Float32Array(n * choices);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < choices; j++) {
      const off = (j - half) * step;
      raw[i * choices + j] =
        fit(path[i], normals[i], off) - 1.2 * Math.abs(off);
    }
  }
  const score = new Float32Array(n * choices);
  const from = new Int8Array(n * choices);
  const window = 4;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < choices; j++) {
      let sum = 0;
      let count = 0;
      for (
        let k = Math.max(0, i - window);
        k <= Math.min(n - 1, i + window);
        k++
      ) {
        sum += raw[k * choices + j];
        count++;
      }
      let best = i ? -Infinity : 0;
      if (i) {
        for (let m = -1; m <= 1; m++) {
          if (j + m < 0 || j + m >= choices) continue;
          const s = score[(i - 1) * choices + j + m] - 6 * Math.abs(m);
          if (s > best) {
            best = s;
            from[i * choices + j] = m;
          }
        }
      }
      score[i * choices + j] = best + sum / count;
    }
  }
  let j = 0;
  for (let k = 1; k < choices; k++) {
    if (score[(n - 1) * choices + k] > score[(n - 1) * choices + j]) j = k;
  }
  const offsets = new Float32Array(n);
  for (let i = n - 1; i >= 0; i--) {
    offsets[i] = (j - half) * step;
    j += from[i * choices + j];
  }
  const moved = path.map((p, i) => {
    let sum = 0;
    let count = 0;
    for (let k = Math.max(0, i - 6); k <= Math.min(n - 1, i + 6); k++) {
      sum += offsets[k];
      count++;
    }
    const off = sum / count;
    return { x: p.x + normals[i].x * off, y: p.y + normals[i].y * off };
  });
  return steady(moved, wireWidth);
}
