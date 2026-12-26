const CLUSTERS = 5;
const MAX_SAMPLES = 500;

/** Colour clusters as flat [r, g, b, variance, penalty] rows. */
export type Palette = Float32Array;

/** Small k-means. Deterministic, so the same outline always gives the same edge. */
export function buildPalette(
  rgba: Uint8ClampedArray,
  samples: number[],
): Palette | null {
  if (!samples.length) return null;
  const every = Math.max(1, Math.floor(samples.length / MAX_SAMPLES));
  const px = samples.filter((_, i) => i % every === 0);
  const k = Math.min(CLUSTERS, px.length);
  const light = (i: number): number =>
    rgba[i * 4] + rgba[i * 4 + 1] + rgba[i * 4 + 2];
  px.sort((a, b) => light(a) - light(b));
  const centre = new Float32Array(k * 3);
  for (let c = 0; c < k; c++) {
    const p = px[Math.floor(((c + 0.5) * px.length) / k)] * 4;
    centre.set([rgba[p], rgba[p + 1], rgba[p + 2]], c * 3);
  }
  const sum = new Float64Array(k * 5);
  for (let round = 0; round < 6; round++) {
    sum.fill(0);
    for (const i of px) {
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c++) {
        const d =
          (rgba[i * 4] - centre[c * 3]) ** 2 +
          (rgba[i * 4 + 1] - centre[c * 3 + 1]) ** 2 +
          (rgba[i * 4 + 2] - centre[c * 3 + 2]) ** 2;
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      for (let ch = 0; ch < 3; ch++) sum[best * 5 + ch] += rgba[i * 4 + ch];
      sum[best * 5 + 3] += bestD;
      sum[best * 5 + 4]++;
    }
    for (let c = 0; c < k; c++) {
      const count = sum[c * 5 + 4];
      if (count)
        for (let ch = 0; ch < 3; ch++)
          centre[c * 3 + ch] = sum[c * 5 + ch] / count;
    }
  }
  const rows: number[] = [];
  for (let c = 0; c < k; c++) {
    const count = sum[c * 5 + 4];
    if (!count) continue;
    const variance = Math.max(60, sum[c * 5 + 3] / count / 3);
    rows.push(
      centre[c * 3],
      centre[c * 3 + 1],
      centre[c * 3 + 2],
      variance,
      1.5 * Math.log(variance) - Math.log(count / px.length),
    );
  }
  return Float32Array.from(rows);
}

/** How badly a colour fits: low when it is close to one of the clusters. */
export function cost(
  palette: Palette,
  r: number,
  g: number,
  b: number,
): number {
  let best = Infinity;
  for (let c = 0; c < palette.length; c += 5) {
    const d =
      (r - palette[c]) ** 2 +
      (g - palette[c + 1]) ** 2 +
      (b - palette[c + 2]) ** 2;
    best = Math.min(best, d / (2 * palette[c + 3]) + palette[c + 4]);
  }
  return best;
}
