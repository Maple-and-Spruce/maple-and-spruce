/**
 * Studio Photo Widget: put a real photo of a handmade piece on a plain
 * background.
 *
 * The visitor draws a rough line around the piece and the tool fits it to the
 * edge. No image generator and no server: the photo never leaves the browser,
 * and every pixel of the piece comes from it. The background and shadow are
 * drawn, which the widget says out loud next to the download.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Slider,
  Stack,
  ThemeProvider,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { theme, brandColors, surfaces, borders, text as textTokens } from '@maple/react/theme';
import {
  applyMark,
  combineLayers,
  MIN_POINTS,
  type Layer,
  type Mark,
  type Tool,
} from './lib/studio-photo/layers';
import type { Point, Raster } from './lib/studio-photo/raster';
import {
  DEFAULT_OPTIONS,
  renderStudio,
  suggestBrightness,
  type StudioImages,
  type StudioOptions,
} from './lib/studio-photo/render-studio';

/** Tracing works on a copy this size, which keeps edge fitting quick. */
const WORK_SIDE = 1400;
/** The finished photo is no larger than this, for phones with little memory. */
const PHOTO_SIDE = 2400;
const ZOOMS = [1, 1.5, 2, 3, 4, 6];

const TOOLS: Record<Tool | 'move', { label: string; help: string }> = {
  outline: {
    label: 'Outline',
    help: 'Draw around the piece, a little outside its edge. Drag to draw freely, or tap point to point. Finish where you started. Do each piece on its own.',
  },
  hole: {
    label: 'Cut a hole',
    help: 'Draw around a gap where the table shows through, like the middle of a ring.',
  },
  wire: {
    label: 'Wire or cord',
    help: 'Tap along a thin wire, cord or hook, then press Finish. The line slides onto the wire. Set the width to match first.',
  },
  add: { label: 'Paint in', help: 'Paint over anything the outline missed.' },
  erase: { label: 'Rub out', help: 'Paint over anything that should not be there.' },
  move: { label: 'Move', help: 'Drag to move around when zoomed in.' },
};

interface Photo {
  name: string;
  full: Raster;
  work: Raster;
  workCanvas: HTMLCanvasElement;
}

export interface StudioPhotoWidgetProps {
  heading?: string;
  intro?: string;
}

function toCanvas(source: CanvasImageSource, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser cannot edit pictures.');
  ctx.imageSmoothingQuality = 'high';
  // See-through pictures would otherwise turn black.
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

function pixels(canvas: HTMLCanvasElement): Raster {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot edit pictures.');
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

async function loadPhoto(file: File): Promise<Photo> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error(
        'This browser could not open that photo. If it came from an iPhone (HEIC), save it as a JPG and try again.',
      );
    }
    const longest = Math.max(img.naturalWidth, img.naturalHeight);
    const sized = (side: number): HTMLCanvasElement => {
      const s = Math.min(1, side / longest);
      return toCanvas(img, Math.round(img.naturalWidth * s), Math.round(img.naturalHeight * s));
    };
    const workCanvas = sized(WORK_SIDE);
    return {
      name: file.name.replace(/\.[^.]+$/, '') || 'photo',
      full: pixels(sized(PHOTO_SIDE)),
      work: pixels(workCanvas),
      workCanvas,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function rasterCanvas(raster: Raster): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = raster.width;
  canvas.height = raster.height;
  canvas
    .getContext('2d')
    ?.putImageData(
      new ImageData(new Uint8ClampedArray(raster.data), raster.width, raster.height),
      0,
      0,
    );
  return canvas;
}

function save(raster: Raster, name: string, type: 'image/png' | 'image/jpeg'): void {
  rasterCanvas(raster).toBlob(
    (blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    type,
    0.93,
  );
}

/** Lets the "working" message paint before a heavy step blocks the page. */
const nextPaint = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 30);
  });

const panel = {
  backgroundColor: surfaces.paper,
  border: `1px solid ${borders.subtle}`,
  borderRadius: 2,
  p: { xs: 2, sm: 3 },
};
const toggles = {
  flexWrap: 'wrap',
  '& .MuiToggleButton-root': {
    textTransform: 'none',
    borderColor: borders.default,
    color: textTokens.secondary,
  },
  '& .Mui-selected': {
    backgroundColor: `${brandColors.sageGreen} !important`,
    color: `${surfaces.paper} !important`,
    borderColor: `${brandColors.sageGreen} !important`,
  },
};

export function StudioPhotoWidget({
  heading = 'Studio Photo Maker',
  intro = 'Put a photo of something you made on a clean, plain background. No AI image generator: it is your real photo, and it never leaves your device.',
}: StudioPhotoWidgetProps): React.ReactElement {
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [layers, setLayers] = useState<Layer[]>([]);
  const [undone, setUndone] = useState<Layer[]>([]);
  const [tool, setTool] = useState<Tool | 'move'>('outline');
  const [points, setPoints] = useState<Point[]>([]);
  const [reach, setReach] = useState(12);
  const [size, setSize] = useState(6);
  const [zoom, setZoom] = useState(1);
  const [options, setOptions] = useState<StudioOptions>(DEFAULT_OPTIONS);
  const [result, setResult] = useState<StudioImages | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mask = useMemo(
    () => (photo ? combineLayers(photo.work.width, photo.work.height, layers) : null),
    [photo, layers],
  );
  const hasPiece = useMemo(() => mask?.data.some((v) => v > 127) ?? false, [mask]);

  const run = useCallback(async (message: string, job: () => void | Promise<void>) => {
    setBusy(message);
    setError(null);
    await nextPaint();
    try {
      await job();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(null);
    }
  }, []);

  const open = (file: File | undefined): void => {
    if (!file) return;
    void run('Opening your photo…', async () => {
      const next = await loadPhoto(file);
      setPhoto(next);
      setLayers([]);
      setUndone([]);
      setPoints([]);
      setResult(null);
      setZoom(1);
      setTool('outline');
      setOptions(DEFAULT_OPTIONS);
    });
  };

  const finish = (marked: Point[]): void => {
    setPoints([]);
    if (!photo || tool === 'move' || marked.length < MIN_POINTS[tool]) return;
    const mark: Mark = { tool, points: marked, size, reach: tool === 'wire' ? Math.max(4, size * 0.4) : reach };
    void run('Finding the edge…', () => {
      const layer = applyMark(photo.work, mark);
      setLayers((all) => [...all, layer]);
      setUndone([]);
      setResult(null);
    });
  };

  const undo = (): void => {
    if (points.length) return setPoints([]);
    const last = layers[layers.length - 1];
    if (!last) return;
    setLayers(layers.slice(0, -1));
    setUndone([...undone, last]);
    setResult(null);
  };
  const redo = (): void => {
    const last = undone[undone.length - 1];
    if (!last) return;
    setUndone(undone.slice(0, -1));
    setLayers([...layers, last]);
    setResult(null);
  };

  const make = (next: StudioOptions): void => {
    if (!photo || !mask) return;
    setOptions(next);
    void run('Making your studio photo…', () => setResult(renderStudio(photo.full, mask, next)));
  };
  const change = (part: Partial<StudioOptions>): void => make({ ...options, ...part });

  const pickTool = (next: Tool | 'move' | null): void => {
    if (!next) return;
    setPoints([]);
    setTool(next);
    if (next === 'wire') setSize(6);
    if (next === 'add' || next === 'erase') setSize(24);
  };
  const usesSize = tool === 'wire' || tool === 'add' || tool === 'erase';

  return (
    <ThemeProvider theme={theme}>
      <Box sx={{ width: '100%', color: textTokens.primary }}>
        <Box sx={{ mb: 3 }}>
          <Typography variant="h5" component="h2" sx={{ fontWeight: 600, mb: 0.5 }}>
            {heading}
          </Typography>
          {intro && (
            <Typography variant="body2" color="textSecondary">
              {intro}
            </Typography>
          )}
        </Box>

        <Stack spacing={3}>
          <Stack spacing={2} sx={panel}>
            <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>
              1. Choose a photo
            </Typography>
            <Box
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                open(e.dataTransfer.files?.[0]);
              }}
              sx={{
                position: 'relative',
                border: `1.5px dashed ${photo ? brandColors.sageGreen : borders.strong}`,
                borderRadius: 2,
                p: photo ? 1.5 : 3,
                textAlign: 'center',
                '&:focus-within': { outline: `2px solid ${brandColors.sageGreen}` },
              }}
            >
              <input
                type="file"
                accept="image/*"
                aria-label="Choose a photo"
                onChange={(e) => {
                  open(e.target.files?.[0]);
                  e.target.value = '';
                }}
                style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }}
              />
              <Typography sx={{ pointerEvents: 'none' }}>
                {photo ? `${photo.name} (tap to change)` : 'Drop a photo here or tap to choose'}
              </Typography>
            </Box>
            {!photo && (
              <Typography variant="body2" color="textSecondary">
                Works best with solid pieces photographed in even light, on a surface that is a
                different color. Clear glass does not work, because the table shows through it.
              </Typography>
            )}
          </Stack>

          {photo && mask && (
            <Stack spacing={2} sx={panel}>
              <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>
                2. Mark your piece
              </Typography>
              <ToggleButtonGroup
                size="small"
                exclusive
                value={tool}
                onChange={(_, v: Tool | 'move' | null) => pickTool(v)}
                aria-label="Marking tool"
                sx={toggles}
              >
                {(Object.keys(TOOLS) as (Tool | 'move')[]).map((k) => (
                  <ToggleButton key={k} value={k}>
                    {TOOLS[k].label}
                  </ToggleButton>
                ))}
              </ToggleButtonGroup>
              <Typography variant="body2" color="textSecondary">
                {TOOLS[tool].help}
              </Typography>

              <Stack direction="row" sx={{ flexWrap: 'wrap', alignItems: 'center', columnGap: 3, rowGap: 1 }}>
                {(tool === 'outline' || tool === 'hole') && (
                  <Setting
                    label="How far to look for the edge"
                    value={reach}
                    min={0}
                    max={30}
                    step={1}
                    onChange={setReach}
                  />
                )}
                {usesSize && (
                  <Setting
                    label={tool === 'wire' ? 'Wire width' : 'Brush size'}
                    value={size}
                    min={2}
                    max={tool === 'wire' ? 40 : 120}
                    step={1}
                    onChange={setSize}
                  />
                )}
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Button
                    size="small"
                    variant="outlined"
                    aria-label="Zoom out"
                    disabled={zoom === ZOOMS[0]}
                    onClick={() => setZoom(ZOOMS[ZOOMS.indexOf(zoom) - 1])}
                  >
                    −
                  </Button>
                  <Typography variant="body2" sx={{ minWidth: 44, textAlign: 'center' }}>
                    {Math.round(zoom * 100)}%
                  </Typography>
                  <Button
                    size="small"
                    variant="outlined"
                    aria-label="Zoom in"
                    disabled={zoom === ZOOMS[ZOOMS.length - 1]}
                    onClick={() => setZoom(ZOOMS[ZOOMS.indexOf(zoom) + 1])}
                  >
                    +
                  </Button>
                </Stack>
              </Stack>

              <TracingCanvas
                photo={photo}
                mask={mask.data}
                marked={hasPiece}
                tool={tool}
                size={usesSize ? size : 0}
                zoom={zoom}
                points={points}
                onPoints={setPoints}
                onFinish={finish}
                disabled={busy !== null}
              />

              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1.5 }}>
                {(tool === 'outline' || tool === 'hole' || tool === 'wire') && (
                  <Button
                    variant="contained"
                    disabled={points.length < MIN_POINTS[tool] || busy !== null}
                    onClick={() => finish(points)}
                  >
                    Finish
                  </Button>
                )}
                <Button
                  variant="outlined"
                  disabled={(!points.length && !layers.length) || busy !== null}
                  onClick={undo}
                >
                  Undo
                </Button>
                <Button
                  variant="outlined"
                  disabled={!undone.length || busy !== null}
                  onClick={redo}
                >
                  Redo
                </Button>
                <Button
                  variant="contained"
                  color="secondary"
                  disabled={!hasPiece || busy !== null}
                  onClick={() =>
                    make({ ...options, brightness: suggestBrightness(photo.full, mask) })
                  }
                >
                  Make studio photo
                </Button>
              </Stack>
            </Stack>
          )}

          <Box role="status" aria-live="polite">
            {busy && <Typography variant="body2">{busy}</Typography>}
          </Box>
          {error && <Alert severity="error">{error}</Alert>}

          {result && photo && (
            <Stack spacing={2} sx={panel}>
              <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>
                3. Adjust and download
              </Typography>
              <ResultCanvas raster={result.photo} />
              <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 4, rowGap: 1.5 }}>
                <Setting
                  label="Brightness"
                  value={options.brightness}
                  min={0.6}
                  max={2}
                  step={0.05}
                  onChange={(brightness) => setOptions({ ...options, brightness })}
                  onCommit={(brightness) => change({ brightness })}
                />
                <Setting
                  label="Cooler to warmer"
                  value={options.warmth}
                  min={-1}
                  max={1}
                  step={0.1}
                  onChange={(warmth) => setOptions({ ...options, warmth })}
                  onCommit={(warmth) => change({ warmth })}
                />
                <Setting
                  label="Shadow"
                  value={options.shadowStrength}
                  min={0}
                  max={1}
                  step={0.05}
                  onChange={(shadowStrength) => setOptions({ ...options, shadowStrength })}
                  onCommit={(shadowStrength) => change({ shadowStrength })}
                />
              </Stack>
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2 }}>
                <Choice
                  label="How the piece sits"
                  value={options.shadow}
                  choices={{ flat: 'Lying flat', standing: 'Standing up', none: 'No shadow' }}
                  onChange={(shadow) => change({ shadow })}
                />
                <Choice
                  label="Background"
                  value={options.background}
                  choices={{ paper: 'Soft paper', white: 'Pure white' }}
                  onChange={(background) => change({ background })}
                />
                <Choice
                  label="Framing"
                  value={options.framing}
                  choices={{ trim: 'Centered', original: 'Same as photo' }}
                  onChange={(framing) => change({ framing })}
                />
              </Stack>
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1.5 }}>
                <Button
                  variant="contained"
                  color="secondary"
                  onClick={() => save(result.photo, `${photo.name}-studio.jpg`, 'image/jpeg')}
                >
                  Download photo
                </Button>
                <Button
                  variant="outlined"
                  onClick={() => save(result.cutout, `${photo.name}-cutout.png`, 'image/png')}
                >
                  Download cutout (clear background)
                </Button>
              </Stack>
              <Typography variant="body2" color="textSecondary">
                Check the color against the real piece before you post it. A fair way to describe
                the result: “Real photo, background replaced.”
              </Typography>
            </Stack>
          )}
        </Stack>
      </Box>
    </ThemeProvider>
  );
}

function Setting({
  label,
  value,
  min,
  max,
  step,
  onChange,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
}): React.ReactElement {
  return (
    <Box sx={{ width: 200 }}>
      <Typography variant="caption" color="textSecondary">
        {label}
      </Typography>
      <Slider
        size="small"
        aria-label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(_, v) => onChange(v as number)}
        onChangeCommitted={(_, v) => onCommit?.(v as number)}
      />
    </Box>
  );
}

function Choice<T extends string>({
  label,
  value,
  choices,
  onChange,
}: {
  label: string;
  value: T;
  choices: Record<T, string>;
  onChange: (value: T) => void;
}): React.ReactElement {
  return (
    <Box>
      <Typography variant="caption" color="textSecondary" sx={{ display: 'block', mb: 0.5 }}>
        {label}
      </Typography>
      <ToggleButtonGroup
        size="small"
        exclusive
        value={value}
        aria-label={label}
        onChange={(_, v: T | null) => v && onChange(v)}
        sx={toggles}
      >
        {(Object.keys(choices) as T[]).map((k) => (
          <ToggleButton key={k} value={k}>
            {choices[k]}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    </Box>
  );
}

function ResultCanvas({ raster }: { raster: Raster }): React.ReactElement {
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
        maxWidth: '100%',
        maxHeight: '75vh',
        border: `1px solid ${borders.subtle}`,
      }}
    />
  );
}

interface TracingCanvasProps {
  photo: Photo;
  mask: Uint8Array;
  marked: boolean;
  tool: Tool | 'move';
  size: number;
  zoom: number;
  points: Point[];
  onPoints: (points: Point[]) => void;
  onFinish: (points: Point[]) => void;
  disabled: boolean;
}

/** The photo with everything outside the selection dimmed, plus the line being drawn. */
function TracingCanvas({
  photo,
  mask,
  marked,
  tool,
  size,
  zoom,
  points,
  onPoints,
  onFinish,
  disabled,
}: TracingCanvasProps): React.ReactElement {
  const frame = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const drawn = useRef<Point[]>([]);
  const dragging = useRef<{ travelled: number; x: number; y: number } | null>(null);
  const centre = useRef({ x: 0.5, y: 0.5 });
  const { width, height } = photo.work;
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
      if (inside && (mask[i - 1] < 128 || mask[i + 1] < 128 || mask[i - width] < 128 || mask[i + width] < 128)) {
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
    ctx.drawImage(photo.workCanvas, 0, 0);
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
      ctx.strokeStyle = tool === 'erase' ? 'rgba(200,60,40,0.4)' : 'rgba(60,160,80,0.45)';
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
  }, [photo, veil, scale, size, tool]);

  useEffect(paint, [paint, points, zoom]);

  // Zoom around whatever is in the middle of the view.
  useEffect(() => {
    const f = frame.current;
    if (!f) return;
    f.scrollLeft = centre.current.x * f.scrollWidth - f.clientWidth / 2;
    f.scrollTop = centre.current.y * f.scrollHeight - f.clientHeight / 2;
  }, [zoom]);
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
      (tool === 'outline' || tool === 'hole') &&
      drawn.current.length > 2 &&
      Math.hypot(p.x - start.x, p.y - start.y) < 14 * scale()
    );
  };

  const down = (e: React.PointerEvent): void => {
    if (disabled || !e.isPrimary || e.button > 0) return;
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
    drawn.current = tool === 'add' || tool === 'erase' ? [p] : [...drawn.current, p];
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
    if (drag.travelled >= 40 && closes(locate(e))) return onFinish(drawn.current);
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
        aria-label="Your photo. Draw on it with a mouse, pen or finger."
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
          touchAction: 'none',
          cursor: tool === 'move' ? 'grab' : 'crosshair',
        }}
      />
    </Box>
  );
}
