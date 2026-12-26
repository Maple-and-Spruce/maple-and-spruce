import { refineOutline } from './refine-outline';
import {
  createMask,
  fillPolygon,
  strokePath,
  type Mask,
  type Point,
  type Raster,
} from './raster';
import { traceWire } from './trace-wire';

/** `area` keeps everything inside the line exactly as drawn, for photos on plain paper. */
export type Tool = 'area' | 'outline' | 'hole' | 'wire' | 'add' | 'erase';

export interface Mark {
  tool: Tool;
  points: Point[];
  /** Wire or brush width, in working pixels. */
  size: number;
  /** How far the edge may move from the drawn line. 0 keeps the line as drawn. */
  reach: number;
}

/** One finished step. Kept separately so undo is just dropping the last one. */
export interface Layer {
  mode: 'add' | 'remove';
  mask: Mask;
}

/** Fewest points that make sense for each tool. */
export const MIN_POINTS: Record<Tool, number> = {
  area: 3,
  outline: 3,
  hole: 3,
  wire: 2,
  add: 1,
  erase: 1,
};

export function applyMark(image: Raster, mark: Mark): Layer {
  const mode = mark.tool === 'hole' || mark.tool === 'erase' ? 'remove' : 'add';
  if (mark.tool === 'outline' || mark.tool === 'hole') {
    return {
      mode,
      mask: refineOutline(image, mark.points, Math.max(0.5, mark.reach)),
    };
  }
  const mask = createMask(image.width, image.height);
  if (mark.tool === 'area') {
    fillPolygon(mask, mark.points);
    return { mode, mask };
  }
  const path =
    mark.tool === 'wire'
      ? traceWire(image, mark.points, mark.size, mark.reach)
      : mark.points;
  strokePath(mask, path, mark.size);
  return { mode, mask };
}

export function combineLayers(
  width: number,
  height: number,
  layers: readonly Layer[],
): Mask {
  const out = createMask(width, height);
  for (const { mode, mask } of layers) {
    for (let i = 0; i < out.data.length; i++) {
      out.data[i] =
        mode === 'add'
          ? Math.max(out.data[i], mask.data[i])
          : Math.min(out.data[i], 255 - mask.data[i]);
    }
  }
  return out;
}
