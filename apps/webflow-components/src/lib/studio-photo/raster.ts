/**
 * Pixel helpers shared by the studio photo tool. Plain typed arrays, no DOM,
 * so everything here runs (and is tested) outside a browser.
 */
export interface Point {
  x: number;
  y: number;
}

/** RGBA pixels. Structurally the same as the browser's `ImageData`. */
export interface Raster {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** One byte per pixel: 0 is background, 255 is the piece. */
export interface Mask {
  width: number;
  height: number;
  data: Uint8Array;
}

export function createMask(width: number, height: number): Mask {
  return { width, height, data: new Uint8Array(width * height) };
}

/** Fills a closed outline (even-odd), sampling at pixel centres. */
export function fillPolygon(mask: Mask, points: readonly Point[]): void {
  const { width, height, data } = mask;
  if (points.length < 3) return;
  const ys = points.map((p) => p.y);
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const y1 = Math.min(height - 1, Math.ceil(Math.max(...ys)));
  for (let y = y0; y <= y1; y++) {
    const cy = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      if (a.y <= cy !== b.y <= cy) {
        xs.push(a.x + ((cy - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const from = Math.max(0, Math.ceil(xs[i] - 0.5));
      const to = Math.min(width - 1, Math.floor(xs[i + 1] - 0.5));
      for (let x = from; x <= to; x++) data[y * width + x] = 255;
    }
  }
}

/** Soft-edged stroke along a path, `diameter` pixels wide. */
export function strokePath(
  mask: Mask,
  path: readonly Point[],
  diameter: number,
): void {
  const { width, height, data } = mask;
  const r = diameter / 2;
  const stamp = (cx: number, cy: number): void => {
    const x0 = Math.max(0, Math.floor(cx - r - 1));
    const x1 = Math.min(width - 1, Math.ceil(cx + r + 1));
    const y0 = Math.max(0, Math.floor(cy - r - 1));
    const y1 = Math.min(height - 1, Math.ceil(cy + r + 1));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const cover = r + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (cover <= 0) continue;
        const i = y * width + x;
        data[i] = Math.max(data[i], Math.round(Math.min(1, cover) * 255));
      }
    }
  };
  const step = Math.max(0.5, r / 4);
  path.forEach((p, i) => {
    const next = path[i + 1];
    if (!next) return stamp(p.x, p.y);
    const n = Math.max(
      1,
      Math.ceil(Math.hypot(next.x - p.x, next.y - p.y) / step),
    );
    for (let k = 0; k < n; k++) {
      stamp(p.x + ((next.x - p.x) * k) / n, p.y + ((next.y - p.y) * k) / n);
    }
  });
}

/**
 * Exact distance from every pixel to the nearest pixel where `is` holds
 * (Felzenszwalb and Huttenlocher's two-pass transform).
 */
export function distanceWhere(
  width: number,
  height: number,
  is: (i: number) => boolean,
): Float32Array {
  const FAR = 1e12;
  const out = new Float64Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = is(i) ? 0 : FAR;
  const n = Math.max(width, height);
  const f = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const pass = (start: number, stride: number, len: number): void => {
    for (let q = 0; q < len; q++) f[q] = out[start + q * stride];
    let k = 0;
    v[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    for (let q = 1; q < len; q++) {
      let s = 0;
      for (;;) {
        const p = v[k];
        s = (f[q] + q * q - (f[p] + p * p)) / (2 * (q - p));
        if (s > z[k] || k === 0) break;
        k--;
      }
      if (s <= z[k]) s = z[k];
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      out[start + q * stride] = (q - v[k]) ** 2 + f[v[k]];
    }
  };
  for (let x = 0; x < width; x++) pass(x, width, height);
  for (let y = 0; y < height; y++) pass(y * width, 1, width);
  return Float32Array.from(out, Math.sqrt);
}

/** Three box blurs, close enough to a Gaussian of this sigma. */
export function blur(
  src: Float32Array,
  width: number,
  height: number,
  sigma: number,
): Float32Array {
  if (sigma < 0.3) return src.slice();
  // Fractional box radius keeps small sigmas accurate.
  const r = (Math.sqrt(4 * sigma * sigma + 1) - 1) / 2;
  const whole = Math.floor(r);
  const part = r - whole;
  const size = 2 * r + 1;
  let a = src.slice();
  let b = new Float32Array(src.length);
  const line = (start: number, stride: number, len: number): void => {
    const at = (q: number): number =>
      a[start + Math.min(len - 1, Math.max(0, q)) * stride];
    let sum = 0;
    for (let q = -whole; q <= whole; q++) sum += at(q);
    for (let q = 0; q < len; q++) {
      b[start + q * stride] =
        (sum + part * (at(q - whole - 1) + at(q + whole + 1))) / size;
      sum += at(q + whole + 1) - at(q - whole);
    }
  };
  for (let k = 0; k < 3; k++) {
    for (let y = 0; y < height; y++) line(y * width, 1, width);
    [a, b] = [b, a];
    for (let x = 0; x < width; x++) line(x, width, height);
    [a, b] = [b, a];
  }
  return a;
}
