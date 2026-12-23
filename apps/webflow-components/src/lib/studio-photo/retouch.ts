import { blur, type Mask, type Raster } from './raster';

/**
 * Covers a painted spot with a piece of the photo from right beside it, like a
 * clone stamp. It tries patches in every direction and keeps the one whose
 * surroundings match best, so patterns carry on where they can.
 *
 * `spot` may be smaller than the photo; it is scaled up to fit.
 */
export function coverSpot(photo: Raster, spot: Mask): Raster {
  const { width, height } = photo;
  const s = width / spot.width;
  let x0 = spot.width;
  let y0 = spot.height;
  let x1 = -1;
  let y1 = -1;
  spot.data.forEach((v, i) => {
    if (v < 128) return;
    const x = i % spot.width;
    const y = Math.floor(i / spot.width);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  });
  if (x1 < 0) return photo;
  const rim = Math.max(3, Math.round(4 * s));
  const left = Math.max(0, Math.floor(x0 * s) - rim);
  const top = Math.max(0, Math.floor(y0 * s) - rim);
  const w = Math.min(width, Math.ceil((x1 + 1) * s) + rim) - left;
  const h = Math.min(height, Math.ceil((y1 + 1) * s) + rim) - top;
  const covered = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.min(spot.width - 1, Math.floor((x + left) / s));
      const sy = Math.min(spot.height - 1, Math.floor((y + top) / s));
      covered[y * w + x] = spot.data[sy * spot.width + sx] > 127 ? 1 : 0;
    }
  }
  const soft = blur(covered, w, h, rim / 3);

  const at = (x: number, y: number): number => (y * width + x) * 4;
  const mismatch = (dx: number, dy: number): number => {
    let sum = 0;
    let count = 0;
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const i = y * w + x;
        // Only the rim just outside the spot says whether the patch belongs.
        if (covered[i]) continue;
        const a = at(x + left, y + top);
        const b = at(x + left + dx, y + top + dy);
        for (let c = 0; c < 3; c++)
          sum += (photo.data[a + c] - photo.data[b + c]) ** 2;
        count++;
      }
    }
    return count ? sum / count : Infinity;
  };
  let best: [number, number] | null = null;
  let bestScore = Infinity;
  // Far enough away that the patch does not include the spot itself.
  const clear = (dx: number, dy: number): boolean => {
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        if (!covered[y * w + x]) continue;
        const ox = x + dx;
        const oy = y + dy;
        if (ox >= 0 && oy >= 0 && ox < w && oy < h && covered[oy * w + ox])
          return false;
      }
    }
    return true;
  };
  for (let ring = 1; ring <= 12; ring++) {
    const distance = ring * rim * 1.5;
    for (let k = 0; k < 24; k++) {
      const dx = Math.round(Math.cos((k / 12) * Math.PI) * distance);
      const dy = Math.round(Math.sin((k / 12) * Math.PI) * distance);
      if (left + dx < 0 || top + dy < 0) continue;
      if (left + dx + w > width || top + dy + h > height || !clear(dx, dy))
        continue;
      // Nearer patches share the light, so they win ties.
      const score = mismatch(dx, dy) * (1 + ring * 0.04);
      if (score < bestScore) {
        bestScore = score;
        best = [dx, dy];
      }
    }
  }
  if (!best) return photo;
  const out = new Uint8ClampedArray(photo.data);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const mix = Math.min(1, soft[y * w + x] * 2);
      if (mix <= 0) continue;
      const a = at(x + left, y + top);
      const b = at(x + left + best[0], y + top + best[1]);
      for (let c = 0; c < 3; c++) {
        out[a + c] = photo.data[a + c] * (1 - mix) + photo.data[b + c] * mix;
      }
    }
  }
  return { width, height, data: out };
}
