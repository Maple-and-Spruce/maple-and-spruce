/** The drawing surface and the finished picture for the studio photo tool. */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Box } from '@mui/material';
import { surfaces, borders } from '@maple/react/theme';
import type { Tool } from './lib/studio-photo/layers';
import { rasterCanvas } from './lib/studio-photo/photo-file';
import type { Point, Raster } from './lib/studio-photo/raster';

const CURSORS: Record<Tool | 'move', string> = {
  area: 'crosshair',
  outline: 'crosshair',
  hole: 'crosshair',
  wire: 'crosshair',
  add: 'cell',
  erase: 'cell',
  move: 'grab',
};

export function ResultCanvas({
  raster,
}: {
  raster: Raster;
}): React.ReactElement {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = raster.width;
    canvas.height = raster.height;
    canvas.getContext('2d')?.drawImage(rasterCanvas(raster), 0, 0);
  }, [raster]);
  return (
    <Box
      component="canvas"
      ref={ref}
      role="img"
      aria-label="Your studio photo"
      sx={{
        display: 'block',
        mx: 'auto',
        // Both limits apply at once, so without these the picture gets squashed.
        alignSelf: 'center',
        width: 'auto',
        height: 'auto',
        objectFit: 'contain',
        maxWidth: '100%',
        maxHeight: '75vh',
        border: `1px solid ${borders.subtle}`,
      }}
    />
  );
}

/** Where to look: a zoom, and optionally the point (0 to 1) to put in the middle. */
export interface View {
  zoom: number;
  centre?: Point;
}

interface TracingCanvasProps {
  photo: Raster;
  mask: Uint8Array;
  marked: boolean;
  /** Null while a question is on screen and there is nothing to draw. */
  tool: Tool | 'move' | null;
  size: number;
  view: View;
  points: Point[];
  onPoints: (points: Point[]) => void;
  onFinish: (points: Point[]) => void;
  disabled: boolean;
}

/** The photo with everything outside the selection dimmed, plus the line being drawn. */
export function TracingCanvas({
  photo,
  mask,
  marked,
  tool,
  size,
  view,
  points,
  onPoints,
  onFinish,
  disabled,
}: TracingCanvasProps): React.ReactElement {
  const frame = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const drawn = useRef<Point[]>([]);
  const dragging = useRef<{ travelled: number; x: number; y: number } | null>(
    null,
  );
  const centre = useRef({ x: 0.5, y: 0.5 });
  const { width, height } = photo;
  const { zoom } = view;
  const picture = useMemo(() => rasterCanvas(photo), [photo]);
  drawn.current = points;

  const veil = useMemo(() => {
    if (!marked) return null;
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const image = ctx.createImageData(width, height);
    for (let i = 0; i < mask.length; i++) {
      image.data.set([255, 255, 255, (255 - mask[i]) * 0.78], i * 4);
      // A thin green rim shows exactly where the cut falls.
      const inside = mask[i] > 127;
      if (
        inside &&
        (mask[i - 1] < 128 ||
          mask[i + 1] < 128 ||
          mask[i - width] < 128 ||
          mask[i + width] < 128)
      ) {
        image.data.set([40, 150, 60, 255], i * 4);
      }
    }
    ctx.putImageData(image, 0, 0);
    return c;
  }, [mask, marked, width, height]);

  /** Screen pixels to photo pixels at the current zoom. */
  const scale = useCallback((): number => {
    const shown = canvas.current?.getBoundingClientRect().width;
    return shown ? width / shown : 1;
  }, [width]);

  const paint = useCallback(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(picture, 0, 0);
    if (veil) ctx.drawImage(veil, 0, 0);
    const line = drawn.current;
    if (!line.length) return;
    const px = scale();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const trace = (): void => {
      ctx.beginPath();
      ctx.moveTo(line[0].x, line[0].y);
      for (const p of line) ctx.lineTo(p.x, p.y);
      ctx.stroke();
    };
    if (size) {
      ctx.lineWidth = size;
      ctx.strokeStyle =
        tool === 'erase' ? 'rgba(200,60,40,0.4)' : 'rgba(60,160,80,0.45)';
      trace();
      if (tool !== 'wire') return;
    }
    ctx.lineWidth = 4 * px;
    ctx.strokeStyle = 'white';
    trace();
    ctx.lineWidth = 2 * px;
    ctx.strokeStyle = 'black';
    trace();
    ctx.beginPath();
    ctx.arc(line[0].x, line[0].y, 7 * px, 0, Math.PI * 2);
    ctx.fillStyle = 'white';
    ctx.fill();
    ctx.stroke();
  }, [picture, veil, scale, size, tool]);

  useEffect(paint, [paint, points, zoom]);

  // Zoom around whatever is in the middle of the view.
  useEffect(() => {
    const f = frame.current;
    if (!f) return;
    if (view.centre) centre.current = view.centre;
    f.scrollLeft = centre.current.x * f.scrollWidth - f.clientWidth / 2;
    f.scrollTop = centre.current.y * f.scrollHeight - f.clientHeight / 2;
  }, [view]);
  const rememberCentre = (): void => {
    const f = frame.current;
    if (!f) return;
    centre.current = {
      x: (f.scrollLeft + f.clientWidth / 2) / f.scrollWidth,
      y: (f.scrollTop + f.clientHeight / 2) / f.scrollHeight,
    };
  };

  const locate = (e: React.PointerEvent): Point => {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - box.left) / box.width) * width,
      y: ((e.clientY - box.top) / box.height) * height,
    };
  };
  const closes = (p: Point): boolean => {
    const start = drawn.current[0];
    return (
      (tool === 'area' || tool === 'outline' || tool === 'hole') &&
      drawn.current.length > 2 &&
      Math.hypot(p.x - start.x, p.y - start.y) < 14 * scale()
    );
  };

  const down = (e: React.PointerEvent): void => {
    if (disabled || !tool || !e.isPrimary || e.button > 0) return;
    // Synthetic pointers in tests have nothing to capture.
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* drawing still works, it just stops at the edge */
    }
    dragging.current = { travelled: 0, x: e.clientX, y: e.clientY };
    if (tool === 'move') return;
    const p = locate(e);
    if (closes(p)) {
      dragging.current = null;
      return onFinish(drawn.current);
    }
    drawn.current =
      tool === 'add' || tool === 'erase' ? [p] : [...drawn.current, p];
    paint();
  };
  const moved = (e: React.PointerEvent): void => {
    const drag = dragging.current;
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.travelled += Math.hypot(dx, dy);
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (tool === 'move') {
      if (frame.current) {
        frame.current.scrollLeft -= dx;
        frame.current.scrollTop -= dy;
      }
      return;
    }
    // A tap that wobbles a little is still a tap.
    if (drag.travelled < 6) return;
    const p = locate(e);
    const last = drawn.current[drawn.current.length - 1];
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < 2 * scale()) return;
    drawn.current = [...drawn.current, p];
    paint();
  };
  const up = (e: React.PointerEvent): void => {
    const drag = dragging.current;
    dragging.current = null;
    if (!drag || tool === 'move') return;
    if (tool === 'add' || tool === 'erase') return onFinish(drawn.current);
    if (drag.travelled >= 40 && closes(locate(e)))
      return onFinish(drawn.current);
    onPoints(drawn.current);
  };

  return (
    <Box
      ref={frame}
      onScroll={rememberCentre}
      sx={{
        overflow: 'auto',
        maxHeight: '75vh',
        border: `1px solid ${borders.subtle}`,
        borderRadius: 1,
        backgroundColor: surfaces.paper,
      }}
    >
      <Box
        component="canvas"
        ref={canvas}
        width={width}
        height={height}
        role="img"
        aria-label={
          tool && tool !== 'move'
            ? 'Your photo. Draw on it with a mouse, pen or finger.'
            : 'Your photo'
        }
        onPointerDown={down}
        onPointerMove={moved}
        onPointerUp={up}
        onPointerCancel={() => {
          dragging.current = null;
          onPoints(drawn.current);
        }}
        sx={{
          display: 'block',
          mx: 'auto',
          // Fits the view at 100%, whichever way the photo is turned.
          width: `calc(min(100%, 75vh * ${width / height}) * ${zoom})`,
          height: 'auto',
          touchAction: tool ? 'none' : 'auto',
          cursor: tool ? CURSORS[tool] : 'default',
        }}
      />
    </Box>
  );
}
