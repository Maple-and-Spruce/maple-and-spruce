import { describe, expect, it } from 'vitest';
import { cleanPaper } from './clean-paper';
import { applyMark, combineLayers } from './layers';
import { minCut } from './min-cut';
import {
  blur,
  createMask,
  distanceWhere,
  fillPolygon,
  type Mask,
  type Point,
  type Raster,
} from './raster';
import { refineOutline } from './refine-outline';
import { coverSpot } from './retouch';
import {
  DEFAULT_OPTIONS,
  removeGlare,
  renderStudio,
  studioFrame,
  suggestBrightness,
  toneCurve,
} from './render-studio';
import { smoothPath, traceWire } from './trace-wire';

/** Repeatable noise, so failures reproduce. */
function noise(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff - 0.5;
  };
}

function paint(
  width: number,
  height: number,
  colour: (x: number, y: number) => [number, number, number],
  grain = 0,
): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  const next = noise(7);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const n = next() * grain;
      const [r, g, b] = colour(x + 0.5, y + 0.5);
      data.set([r + n, g + n, b + n, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

const circle = (cx: number, cy: number, r: number, wobble = 0): Point[] =>
  Array.from({ length: 40 }, (_, i) => {
    const t = (i / 40) * Math.PI * 2;
    const rr = r + wobble * Math.sin(i * 1.7);
    return { x: cx + rr * Math.cos(t), y: cy + rr * Math.sin(t) };
  });

/** Overlap over union against a shape known from the way the image was painted. */
function overlap(
  mask: Mask,
  inside: (x: number, y: number) => boolean,
): number {
  let both = 0;
  let either = 0;
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) {
      const a = mask.data[y * mask.width + x] > 127;
      const b = inside(x + 0.5, y + 0.5);
      if (a && b) both++;
      if (a || b) either++;
    }
  }
  return both / either;
}

const COPPER: [number, number, number] = [190, 120, 80];
const WOOD: [number, number, number] = [150, 125, 95];
const onDisc = (x: number, y: number): boolean =>
  Math.hypot(x - 100, y - 100) < 50;
const disc = paint(200, 200, (x, y) => (onDisc(x, y) ? COPPER : WOOD), 24);

describe('raster helpers', () => {
  it('fills a polygon at pixel centres', () => {
    const m = createMask(10, 10);
    fillPolygon(m, [
      { x: 2, y: 2 },
      { x: 6, y: 2 },
      { x: 6, y: 5 },
      { x: 2, y: 5 },
    ]);
    expect(m.data.reduce((n, v) => n + (v ? 1 : 0), 0)).toBe(12);
  });

  it('measures exact distances', () => {
    const d = distanceWhere(9, 9, (i) => i === 0);
    expect(d[4 * 9 + 3]).toBeCloseTo(5);
  });

  it('keeps total light when blurring', () => {
    const a = new Float32Array(41 * 41);
    a[20 * 41 + 20] = 1;
    const b = blur(a, 41, 41, 3);
    expect(b.reduce((x, y) => x + y, 0)).toBeCloseTo(1, 2);
    expect(b[20 * 41 + 20]).toBeLessThan(0.05);
  });
});

/** Tries every labelling, to check the solver against the true minimum. */
function bruteForce(
  n: number,
  nb: Int32Array,
  cap: Float32Array,
  term: Float32Array,
): number {
  let best = Infinity;
  for (let bits = 0; bits < 1 << n; bits++)
    best = Math.min(
      best,
      energy(n, nb, cap, term, (i) => (bits >> i) & 1),
    );
  return best;
}
function energy(
  n: number,
  nb: Int32Array,
  cap: Float32Array,
  term: Float32Array,
  label: (i: number) => number,
): number {
  let e = 0;
  for (let i = 0; i < n; i++) {
    if (term[i] > 0 && !label(i)) e += term[i];
    if (term[i] < 0 && label(i)) e -= term[i];
    for (let k = 0; k < 8; k++) {
      const j = nb[i * 8 + k];
      if (j >= 0 && label(i) && !label(j)) e += cap[i * 8 + k];
    }
  }
  return e;
}

describe('minCut', () => {
  it('matches brute force on random grids', () => {
    const next = noise(3);
    for (let round = 0; round < 60; round++) {
      const w = 4;
      const n = 12;
      const nb = new Int32Array(n * 8).fill(-1);
      const cap = new Float32Array(n * 8);
      const steps = [
        [-1, -1],
        [0, -1],
        [1, -1],
        [-1, 0],
        [1, 0],
        [-1, 1],
        [0, 1],
        [1, 1],
      ];
      for (let i = 0; i < n; i++) {
        steps.forEach(([dx, dy], k) => {
          const x = (i % w) + dx;
          const y = Math.floor(i / w) + dy;
          if (x < 0 || y < 0 || x >= w || y >= n / w) return;
          nb[i * 8 + k] = y * w + x;
          cap[i * 8 + k] = Math.round((next() + 0.5) * 6);
        });
      }
      const term = Float32Array.from({ length: n }, () =>
        Math.round(next() * 24),
      );
      const want = bruteForce(n, nb, cap, term);
      const cut = minCut({
        neighbours: nb,
        capacity: cap.slice(),
        terminal: term.slice(),
      });
      expect(energy(n, nb, cap, term, (i) => cut[i])).toBeCloseTo(want);
    }
  });
});

describe('refineOutline', () => {
  it('pulls a sloppy outline onto the real edge', () => {
    const sloppy = circle(103, 98, 54, 5);
    const asDrawn = createMask(200, 200);
    fillPolygon(asDrawn, sloppy);
    const refined = refineOutline(disc, sloppy, 14);
    expect(overlap(asDrawn, onDisc)).toBeLessThan(0.88);
    expect(overlap(refined, onDisc)).toBeGreaterThan(0.95);
  });

  it('returns an empty mask for an unfinished outline', () => {
    expect(refineOutline(disc, [{ x: 1, y: 1 }], 10).data.some(Boolean)).toBe(
      false,
    );
  });

  it('copes with an outline that runs off the photo', () => {
    const corner = paint(
      80,
      80,
      (x, y) => (x + y < 60 ? COPPER : [40, 60, 90]),
      10,
    );
    const m = refineOutline(
      corner,
      [
        { x: -5, y: -5 },
        { x: 68, y: -5 },
        { x: -5, y: 68 },
      ],
      10,
    );
    expect(overlap(m, (x, y) => x + y < 60)).toBeGreaterThan(0.93);
  });
});

describe('traceWire', () => {
  const wireY = (x: number): number => 50 + 12 * Math.sin(x / 25);
  const wire = (colour: [number, number, number]): Raster =>
    paint(
      200,
      100,
      (x, y) => (Math.abs(y - wireY(x)) < 1.8 ? colour : WOOD),
      16,
    );
  const clicks = [20, 60, 100, 140, 180].map((x, i) => ({
    x,
    y: wireY(x) + (i % 2 ? 3 : -3),
  }));

  it.each([
    ['light', [235, 235, 235]],
    ['dark', [30, 25, 25]],
  ] as const)('slides onto a %s wire', (_, colour) => {
    const off = (p: Point): number => Math.abs(p.y - wireY(p.x));
    const path = traceWire(wire([...colour]), clicks, 4, 6);
    const middle = path.slice(12, -12);
    expect(Math.max(...middle.map(off))).toBeLessThan(1.6);
    expect(Math.max(...smoothPath(clicks).map(off))).toBeGreaterThan(2.5);
  });
});

describe('traceWire on a thick, shiny wire', () => {
  it('follows the middle of the wire, not the highlight', () => {
    const image = paint(
      220,
      100,
      (x, y) => {
        const d = y - 50;
        if (Math.abs(d) > 5) return WOOD;
        // The streak wanders from one side of the wire to the other.
        return Math.abs(d - 3 * Math.sin(x / 18)) < 1
          ? [250, 215, 190]
          : [95, 60, 50];
      },
      10,
    );
    const clicks = [15, 50, 85, 120, 155, 205].map((x, i) => ({
      x,
      y: 50 + (i % 2 ? 2 : -2),
    }));
    const path = traceWire(image, clicks, 10, 4).slice(15, -15);
    expect(Math.max(...path.map((p) => Math.abs(p.y - 50)))).toBeLessThan(1.3);
  });
});

describe('layers', () => {
  it('cuts holes and restores them on undo', () => {
    const add = applyMark(disc, {
      tool: 'outline',
      points: circle(100, 100, 52),
      size: 1,
      reach: 8,
    });
    const erase = applyMark(disc, {
      tool: 'erase',
      points: [{ x: 100, y: 100 }],
      size: 20,
      reach: 0,
    });
    const middle = 100 * 200 + 100;
    expect(combineLayers(200, 200, [add]).data[middle]).toBe(255);
    expect(combineLayers(200, 200, [add, erase]).data[middle]).toBe(0);
  });
});

describe('renderStudio', () => {
  const mask = refineOutline(disc, circle(100, 100, 53), 8);

  it('trims with an even margin around the piece', () => {
    const f = studioFrame(disc, mask, 'trim');
    expect(f).not.toBeNull();
    expect(Math.abs((f?.width ?? 0) - 118)).toBeLessThan(5);
  });

  it('keeps a piece that leaves the photo touching the edge', () => {
    const m = createMask(200, 200);
    fillPolygon(m, [
      { x: 0, y: 50 },
      { x: 80, y: 50 },
      { x: 80, y: 90 },
      { x: 0, y: 90 },
    ]);
    const f = studioFrame(disc, m, 'trim');
    expect(f?.x).toBe(0);
    expect(f?.y).toBeGreaterThan(0);
  });

  it('replaces the table with paper and leaves the piece alone', () => {
    const out = renderStudio(disc, mask, {
      ...DEFAULT_OPTIONS,
      brightness: 1,
      shadow: 'none',
    });
    if (!out) throw new Error('nothing rendered');
    const { photo, cutout } = out;
    expect(photo.data[0]).toBeGreaterThan(235);
    expect(cutout.data[3]).toBe(0);
    const c =
      (Math.floor(photo.height / 2) * photo.width +
        Math.floor(photo.width / 2)) *
      4;
    expect(Math.abs(photo.data[c] - COPPER[0])).toBeLessThan(25);
    expect(cutout.data[c + 3]).toBe(255);
  });

  it('casts a shadow to the lower right', () => {
    const opts = {
      ...DEFAULT_OPTIONS,
      background: 'white' as const,
      shadowStrength: 1,
    };
    const { photo } = renderStudio(disc, mask, opts) ?? {};
    if (!photo) throw new Error('nothing rendered');
    const at = (dx: number, dy: number): number => {
      const x = Math.floor(photo.width / 2 + dx);
      const y = Math.floor(photo.height / 2 + dy);
      return photo.data[(y * photo.width + x) * 4];
    };
    expect(at(38, 38)).toBeLessThan(at(-38, -38));
  });

  it('has nothing to show before anything is selected', () => {
    expect(
      renderStudio(disc, createMask(200, 200), DEFAULT_OPTIONS),
    ).toBeNull();
  });

  it('suggests more light for a dark photo than a bright one', () => {
    const dark = paint(200, 200, () => [90, 70, 60]);
    const bright = paint(200, 200, () => [230, 225, 220]);
    expect(suggestBrightness(dark, mask)).toBeGreaterThan(
      suggestBrightness(bright, mask),
    );
  });

  it('brightens without clipping mid tones', () => {
    const curve = toneCurve(1.3);
    expect(curve[128]).toBeGreaterThan(128);
    expect(curve[128]).toBeLessThan(160);
    expect(curve[255]).toBeLessThanOrEqual(255);
  });
});

describe('coverSpot', () => {
  const stripes = (x: number, y: number): [number, number, number] =>
    Math.floor(x / 10) % 2 ? [40, 90 + y / 5, 90] : [200, 190, 150];
  const twig = (x: number, y: number): boolean =>
    Math.abs(x - 60) < 3 && y > 40 && y < 80;

  it('hides the spot and carries the pattern on', () => {
    const dirty = paint(120, 120, (x, y) =>
      twig(x, y) ? [90, 50, 20] : stripes(x, y),
    );
    const spot = createMask(120, 120);
    fillPolygon(spot, [
      { x: 55, y: 37 },
      { x: 65, y: 37 },
      { x: 65, y: 83 },
      { x: 55, y: 83 },
    ]);
    const { data } = coverSpot(dirty, spot);
    let worst = 0;
    for (let y = 42; y < 78; y++) {
      const i = (y * 120 + 57) * 4;
      worst = Math.max(worst, Math.abs(data[i] - stripes(57.5, y)[0]));
    }
    expect(worst).toBeLessThan(30);
  });

  it('leaves the photo alone when nothing is painted', () => {
    expect(coverSpot(disc, createMask(200, 200))).toBe(disc);
  });
});

describe('removeGlare', () => {
  it('brings violet reflections back to copper and leaves copper and black alone', () => {
    const rgb = Float32Array.from([150, 130, 175, 190, 120, 80, 15, 15, 25]);
    removeGlare(rgb, 'copper');
    expect(rgb[0]).toBeGreaterThan(rgb[2] + 25);
    expect([...rgb.slice(3)]).toEqual([190, 120, 80, 15, 15, 25]);
  });
});

describe('cleanPaper', () => {
  /** Paper lit from the left, with a pale see-through disc, its shadow, a pen line and table. */
  const light = (x: number): number => 0.75 - x / 900;
  const scene = paint(
    300,
    300,
    (x, y) => {
      if (x + y > 540) return [120, 70, 30];
      if (Math.abs(y - 230) < 3) return [20, 20, 20];
      const d = Math.hypot(x - 120, y - 120);
      const tone = d < 40 && d > 34 ? 0.6 : d < 34 ? 0.9 : 1;
      const v = 235 * light(x) * tone;
      return [v, v * 0.96, v * 0.86];
    },
    4,
  );
  const area = applyMark(scene, {
    tool: 'area',
    points: circle(120, 120, 70),
    size: 1,
    reach: 0,
  });
  const run = (options = {}) => {
    const out = cleanPaper(scene, area.mask, {
      ...DEFAULT_OPTIONS,
      brightness: 1,
      background: 'white',
      framing: 'original',
      ...options,
    });
    if (!out) throw new Error('nothing rendered');
    return (x: number, y: number): number[] => [
      ...out.photo.data.slice((y * 300 + x) * 4, (y * 300 + x) * 4 + 3),
    ];
  };

  it('evens out dim, yellowish paper to clean white', () => {
    const at = run();
    for (const [x, y] of [
      [70, 120],
      [170, 120],
      [120, 178],
      [10, 10],
      [280, 290],
      [150, 230],
    ]) {
      expect(Math.min(...at(x, y))).toBeGreaterThan(248);
    }
  });

  it('keeps the rim and the faint tone of clear glass', () => {
    const at = run();
    expect(at(120, 83)[1]).toBeLessThan(150);
    const glass = at(120, 120);
    expect(glass[1]).toBeLessThan(240);
    expect(glass[1]).toBeGreaterThan(190);
    expect(Math.max(...glass) - Math.min(...glass)).toBeLessThan(12);
  });

  it('gives up when there is no paper to learn from', () => {
    const everything = createMask(300, 300);
    everything.data.fill(255);
    expect(cleanPaper(scene, everything, DEFAULT_OPTIONS)).toBeNull();
  });
});
