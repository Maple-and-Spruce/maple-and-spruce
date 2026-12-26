/**
 * Studio Photo Widget: put a real photo of a handmade piece on a plain
 * background.
 *
 * The visitor makes the decisions and the tool does the fiddly part. It asks
 * one question at a time, in the order someone retouching by hand would: draw
 * round the piece, check the edge, look for gaps, hooks and things in the way,
 * then settle the light. Pieces photographed on plain paper take a shorter way:
 * the paper is cleaned up around them and nothing is cut out. No AI and no server: the photo never leaves the
 * browser, and every pixel of the piece comes from it.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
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
import {
  theme,
  brandColors,
  surfaces,
  borders,
  text as textTokens,
} from '@maple/react/theme';
import {
  applyMark,
  combineLayers,
  MIN_POINTS,
  type Layer,
  type Mark,
  type Tool,
} from './lib/studio-photo/layers';
import { loadPhoto, save, type Photo } from './lib/studio-photo/photo-file';
import {
  createMask,
  strokePath,
  type Mask,
  type Point,
} from './lib/studio-photo/raster';
import {
  DEFAULT_OPTIONS,
  renderStudio,
  suggestBrightness,
  type StudioImages,
  type StudioOptions,
} from './lib/studio-photo/render-studio';
import { coverSpot } from './lib/studio-photo/retouch';
import { cleanPaper } from './lib/studio-photo/clean-paper';
import { ResultCanvas, TracingCanvas, type View } from './StudioPhotoCanvas';

const FIT: View = { zoom: 1 };
const ZOOMS = [1, 1.5, 2, 3, 4, 6];
/** How far the edge may sit from the drawn line, to begin with. */
const REACH = 12;
/** A wire's width before the visitor sets it, in working pixels. */
const WIRE = 7;

/**
 * Where the visitor is. `draw-*` steps wait for a drawing, `check` shows what
 * came of it, and the `ask-*` steps are yes or no questions.
 */
type Step =
  | 'ask-surface'
  | 'draw-area'
  | 'ask-area'
  | 'ask-kind'
  | 'draw-outline'
  | 'draw-wire'
  | 'draw-hole'
  | 'check'
  | 'touch-up'
  | 'ask-gap'
  | 'ask-wire'
  | 'ask-more'
  | 'ask-spot'
  | 'draw-spot'
  | 'result';

/** Everything Back has to restore. Never changed in place. */
interface Progress {
  step: Step;
  /** On plain paper, so clean the paper instead of cutting the piece out. */
  paper: boolean;
  photo: Photo;
  layers: Layer[];
  /** The drawing being checked, kept so its edge can be refitted. */
  mark: Mark | null;
  view: View;
  options: StudioOptions;
  /** Last wire width used, since one photo's wires are often alike. */
  wire: number;
  /** Pieces finished so far, for the wording of the questions. */
  pieces: number;
}

const DRAWING: Partial<
  Record<Step, { tool: Tool; title: string; help: string }>
> = {
  'draw-area': {
    tool: 'area',
    title: 'Draw loosely around what you want to keep',
    help: 'Leave a little bare paper all the way around, including its shadow. Steer clear of drawings, tools and the edge of the paper. Drag around in one go, or tap from point to point, and end where you began.',
  },
  'draw-outline': {
    tool: 'outline',
    title: 'Draw around the piece',
    help: 'Stay just outside its edge. It does not have to be neat. Drag all the way around in one go, or tap from point to point, and end where you began. Leave out wires, hooks and chains for now.',
  },
  'draw-hole': {
    tool: 'hole',
    title: 'Draw around the gap',
    help: 'Follow the inside edge of the gap, all the way around.',
  },
  'draw-wire': {
    tool: 'wire',
    title: 'Tap along the wire',
    help: 'Tap at one end, then every little way along it, closer together on the curves. At the other end, press Done.',
  },
};

/** Thicker wires get more room to settle, since the taps are further off. */
const wireReach = (size: number): number => Math.max(4, size * 0.4);

/** Lets the "working" message paint before a heavy step blocks the page. */
const nextPaint = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 30);
  });

/** A view that fills the frame with whatever a layer covers. */
function viewOf(mask: Mask): View {
  let x0 = mask.width;
  let y0 = mask.height;
  let x1 = 0;
  let y1 = 0;
  mask.data.forEach((v, i) => {
    if (v < 128) return;
    const x = i % mask.width;
    const y = Math.floor(i / mask.width);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  });
  if (x1 <= x0 || y1 <= y0) return FIT;
  const zoom = 0.8 * Math.min(mask.width / (x1 - x0), mask.height / (y1 - y0));
  return {
    zoom: Math.max(1, Math.min(5, zoom)),
    centre: { x: (x0 + x1) / 2 / mask.width, y: (y0 + y1) / 2 / mask.height },
  };
}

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

export interface StudioPhotoWidgetProps {
  heading?: string;
  intro?: string;
}

export function StudioPhotoWidget({
  heading = 'Studio Photo Maker',
  intro = 'Put a photo of something you made on a clean, plain background. You make the choices, one at a time. No AI: it is your real photo, and it never leaves your device.',
}: StudioPhotoWidgetProps): React.ReactElement {
  const [now, setNow] = useState<Progress | null>(null);
  const [past, setPast] = useState<Progress[]>([]);
  const [points, setPoints] = useState<Point[]>([]);
  const [brush, setBrush] = useState<'add' | 'erase' | 'move'>('erase');
  const [brushSize, setBrushSize] = useState(18);
  const [moving, setMoving] = useState(false);
  const [result, setResult] = useState<StudioImages | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const top = useRef<HTMLDivElement | null>(null);

  const mask = useMemo(
    () =>
      now
        ? combineLayers(now.photo.work.width, now.photo.work.height, now.layers)
        : null,
    [now],
  );
  const hasPiece = useMemo(
    () => mask?.data.some((v) => v > 127) ?? false,
    [mask],
  );

  const run = useCallback(
    async (message: string, job: () => void | Promise<void>) => {
      setBusy(message);
      setError(null);
      await nextPaint();
      try {
        await job();
      } catch (e) {
        setError(
          e instanceof Error
            ? e.message
            : 'Something went wrong. Please try again.',
        );
      } finally {
        setBusy(null);
      }
    },
    [],
  );

  const open = (file: File | undefined): void => {
    if (!file) return;
    void run('Opening your photo…', async () => {
      const photo = await loadPhoto(file);
      setPast([]);
      setPoints([]);
      setResult(null);
      setNow({
        step: 'ask-surface',
        paper: false,
        photo,
        layers: [],
        mark: null,
        view: FIT,
        options: DEFAULT_OPTIONS,
        wire: WIRE,
        pieces: 0,
      });
    });
  };

  const go = (change: Partial<Progress>): void => {
    if (!now) return;
    setPast([...past, now]);
    setNow({ ...now, ...change });
    setPoints([]);
    setMoving(false);
    top.current?.scrollIntoView?.({ block: 'nearest' });
  };
  const back = (): void => {
    if (points.length) return setPoints([]);
    const last = past[past.length - 1];
    if (!last) return;
    setPast(past.slice(0, -1));
    setNow(last);
    if (last.step !== 'result') setResult(null);
  };

  /** Fits a drawing to the photo and shows it for checking. Adjusting it is not a new step. */
  const fit = (mark: Mark, layers: Layer[], adjusting = false): void => {
    if (!now) return;
    void run(
      mark.tool === 'wire' ? 'Finding the wire…' : 'Finding the edge…',
      () => {
        const layer = applyMark(now.photo.work, mark);
        if (!layer.mask.data.some((v) => v > 127)) {
          setPoints([]);
          throw new Error(
            'Nothing was found inside that line. Try drawing it again, a bit larger.',
          );
        }
        const next = {
          step: 'check' as const,
          mark,
          layers: [...layers, layer],
          wire: mark.tool === 'wire' ? mark.size : now.wire,
        };
        if (adjusting) setNow({ ...now, ...next });
        else go({ ...next, view: viewOf(layer.mask) });
      },
    );
  };

  const finishDrawing = (drawn: Point[]): void => {
    if (!now) return;
    const { photo, layers, step } = now;
    if (step === 'touch-up') {
      if (brush === 'move') return;
      const layer = applyMark(photo.work, {
        tool: brush,
        points: drawn,
        size: brushSize,
        reach: 0,
      });
      return go({ layers: [...layers, layer], view: { zoom: now.view.zoom } });
    }
    if (step === 'draw-spot') {
      const spot = createMask(photo.work.width, photo.work.height);
      strokePath(spot, drawn, brushSize);
      setPoints([]);
      void run('Covering it…', () =>
        go({
          photo: {
            ...photo,
            full: coverSpot(photo.full, spot),
            work: coverSpot(photo.work, spot),
          },
          view: { zoom: now.view.zoom },
        }),
      );
      return;
    }
    const tool = DRAWING[step]?.tool;
    if (!tool || drawn.length < MIN_POINTS[tool]) return;
    if (tool !== 'wire')
      return fit({ tool, points: drawn, size: 1, reach: REACH }, layers);
    fit(
      { tool, points: drawn, size: now.wire, reach: wireReach(now.wire) },
      layers,
    );
  };

  const refit = (change: Partial<Mark>): void => {
    if (now?.mark)
      fit({ ...now.mark, ...change }, now.layers.slice(0, -1), true);
  };
  const redraw = (): void => {
    if (!now?.mark) return;
    const steps = {
      area: 'draw-area',
      outline: 'draw-outline',
      hole: 'draw-hole',
      wire: 'draw-wire',
    } as const;
    const { tool } = now.mark;
    if (tool === 'add' || tool === 'erase') return;
    go({
      step: steps[tool],
      layers: now.layers.slice(0, -1),
      mark: null,
      view: FIT,
    });
  };

  const make = (options: StudioOptions, arrive: boolean): void => {
    if (!now || !mask) return;
    void run('Making your studio photo…', () => {
      const images = (now.paper ? cleanPaper : renderStudio)(
        now.photo.full,
        mask,
        options,
      );
      if (!images) {
        throw new Error(
          'There is not enough bare paper around your line to work from. Go back and draw it again with more paper showing, or start over and choose “Something else”.',
        );
      }
      setResult(images);
      if (arrive) go({ step: 'result', options });
      else setNow({ ...now, options });
    });
  };
  const adjust = (part: Partial<StudioOptions>): void => {
    if (now) make({ ...now.options, ...part }, false);
  };

  const step = now?.step;
  const drawing = step ? DRAWING[step] : undefined;
  const painting = step === 'touch-up' || step === 'draw-spot';
  let tool: Tool | 'move' | null = drawing?.tool ?? null;
  if (step === 'touch-up') tool = brush;
  if (step === 'draw-spot') tool = 'erase';
  if (moving) tool = 'move';

  return (
    <ThemeProvider theme={theme}>
      <Box sx={{ width: '100%', color: textTokens.primary }}>
        <Box sx={{ mb: 3 }}>
          <Typography
            variant="h5"
            component="h2"
            sx={{ fontWeight: 600, mb: 0.5 }}
          >
            {heading}
          </Typography>
          {intro && (
            <Typography variant="body2" color="textSecondary">
              {intro}
            </Typography>
          )}
        </Box>

        <Stack
          ref={top}
          spacing={2}
          sx={{
            backgroundColor: surfaces.paper,
            border: `1px solid ${borders.subtle}`,
            borderRadius: 2,
            p: { xs: 2, sm: 3 },
          }}
        >
          {!now && <PhotoPicker onPick={open} />}

          {now && mask && step && step !== 'result' && (
            <>
              <Prompt
                step={step}
                mark={now.mark}
                pieces={now.pieces}
                paper={now.paper}
                disabled={busy !== null}
                go={go}
                refit={refit}
                redraw={redraw}
                onMake={() =>
                  make(
                    {
                      ...now.options,
                      brightness: now.paper
                        ? 1
                        : suggestBrightness(now.photo.full, mask),
                    },
                    true,
                  )
                }
              />
              {step === 'touch-up' && (
                <Choice
                  label="Brush"
                  value={brush}
                  choices={{
                    erase: 'Rub out',
                    add: 'Paint back in',
                    move: 'Move around',
                  }}
                  onChange={setBrush}
                />
              )}
              <Stack
                direction="row"
                sx={{
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  columnGap: 3,
                  rowGap: 1,
                }}
              >
                {painting && (
                  <Setting
                    label="Brush size"
                    value={brushSize}
                    min={4}
                    max={80}
                    step={1}
                    onChange={setBrushSize}
                  />
                )}
                {step === 'check' && now.mark?.tool === 'wire' && (
                  <Setting
                    label="Wire width"
                    value={now.wire}
                    min={2}
                    max={40}
                    step={0.5}
                    onChange={(wire) => setNow({ ...now, wire })}
                    onCommit={(size) => refit({ size, reach: wireReach(size) })}
                  />
                )}
                <Zoom
                  view={now.view}
                  onChange={(view) => setNow({ ...now, view })}
                />
                {(drawing || step === 'draw-spot') && now.view.zoom > 1 && (
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => setMoving(!moving)}
                  >
                    {moving ? 'Back to drawing' : 'Move around'}
                  </Button>
                )}
              </Stack>
              <TracingCanvas
                photo={now.photo.work}
                mask={mask.data}
                marked={hasPiece}
                tool={tool}
                size={painting ? brushSize : 0}
                view={now.view}
                points={points}
                onPoints={setPoints}
                onFinish={finishDrawing}
                disabled={busy !== null}
              />
            </>
          )}

          {now && result && step === 'result' && (
            <Result
              images={result}
              name={now.photo.name}
              paper={now.paper}
              options={now.options}
              disabled={busy !== null}
              preview={(part) =>
                setNow({ ...now, options: { ...now.options, ...part } })
              }
              adjust={adjust}
            />
          )}

          <Box role="status" aria-live="polite">
            {busy && <Typography variant="body2">{busy}</Typography>}
          </Box>
          {error && <Alert severity="error">{error}</Alert>}

          {now && (
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1.5 }}>
              {drawing && (
                <Button
                  variant="contained"
                  disabled={
                    points.length < MIN_POINTS[drawing.tool] || busy !== null
                  }
                  onClick={() => finishDrawing(points)}
                >
                  Done
                </Button>
              )}
              <Button
                variant="outlined"
                disabled={(!past.length && !points.length) || busy !== null}
                onClick={back}
              >
                {points.length ? 'Clear my line' : 'Back'}
              </Button>
              <Button
                variant="text"
                disabled={busy !== null}
                onClick={() => {
                  setNow(null);
                  setPast([]);
                  setPoints([]);
                  setResult(null);
                }}
              >
                Start over
              </Button>
            </Stack>
          )}
        </Stack>
      </Box>
    </ThemeProvider>
  );
}

function PhotoPicker({
  onPick,
}: {
  onPick: (file: File | undefined) => void;
}): React.ReactElement {
  return (
    <>
      <Heading title="Choose a photo" />
      <Box
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          onPick(e.dataTransfer.files?.[0]);
        }}
        sx={{
          position: 'relative',
          border: `1.5px dashed ${borders.strong}`,
          borderRadius: 2,
          p: 3,
          textAlign: 'center',
          '&:focus-within': { outline: `2px solid ${brandColors.sageGreen}` },
        }}
      >
        <input
          type="file"
          accept="image/*"
          aria-label="Choose a photo"
          onChange={(e) => {
            onPick(e.target.files?.[0]);
            e.target.value = '';
          }}
          style={{
            position: 'absolute',
            inset: 0,
            opacity: 0,
            cursor: 'pointer',
          }}
        />
        <Typography sx={{ pointerEvents: 'none' }}>
          Drop a photo here or tap to choose
        </Typography>
      </Box>
      <Typography variant="body2" color="textSecondary">
        Best with solid pieces in even light, on a surface that is a different
        color. Clear glass needs plain white paper under it.
      </Typography>
    </>
  );
}

function Heading({
  title,
  help,
}: {
  title: string;
  help?: string;
}): React.ReactElement {
  return (
    <Box>
      <Typography variant="h6" component="h3" sx={{ fontWeight: 600 }}>
        {title}
      </Typography>
      {help && (
        <Typography variant="body2" color="textSecondary">
          {help}
        </Typography>
      )}
    </Box>
  );
}

interface PromptProps {
  step: Step;
  mark: Mark | null;
  pieces: number;
  paper: boolean;
  disabled: boolean;
  go: (change: Partial<Progress>) => void;
  refit: (change: Partial<Mark>) => void;
  redraw: () => void;
  onMake: () => void;
}

interface Answer {
  label: string;
  onClick: () => void;
  /** The answer that moves things along. */
  main?: boolean;
}

/** The question or instruction for a step, with its answers as buttons. */
function Prompt(props: PromptProps): React.ReactElement {
  const { title, help, answers } = promptFor(props);
  return (
    <>
      <Heading title={title} help={help} />
      {answers.length > 0 && (
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1.5 }}>
          {answers.map((a) => (
            <Button
              key={a.label}
              variant={a.main ? 'contained' : 'outlined'}
              disabled={props.disabled}
              onClick={a.onClick}
            >
              {a.label}
            </Button>
          ))}
        </Stack>
      )}
    </>
  );
}

function promptFor({
  step,
  mark,
  pieces,
  paper,
  go,
  refit,
  redraw,
  onMake,
}: PromptProps): {
  title: string;
  help?: string;
  answers: Answer[];
} {
  const drawing = DRAWING[step];
  if (drawing) return { ...drawing, answers: [] };
  switch (step) {
    case 'ask-surface':
      return {
        title: 'What is it sitting on in the photo?',
        help: 'Plain paper is the quickest, and the only way that works for clear glass.',
        answers: [
          {
            label: 'Plain white or pale paper',
            main: true,
            onClick: () => go({ step: 'draw-area', paper: true }),
          },
          {
            label: 'Something else',
            main: true,
            onClick: () => go({ step: 'ask-kind', paper: false }),
          },
        ],
      };
    case 'ask-area':
      return {
        title: 'Is there anything else to keep?',
        help: 'Everything pale will be replaced by clean paper.',
        answers: [
          {
            label: 'Yes, draw around it',
            onClick: () => go({ step: 'draw-area', view: FIT }),
          },
          {
            label: 'No, that is all of it',
            main: true,
            onClick: () => go({ step: 'ask-spot' }),
          },
        ],
      };
    case 'ask-kind':
      return {
        title: pieces
          ? 'What is the next piece like?'
          : 'Pick one piece to start with. What is it like?',
        help: 'Do one piece at a time. For a pair of earrings, that is one earring.',
        answers: [
          {
            label: 'Solid',
            main: true,
            onClick: () => go({ step: 'draw-outline', view: FIT }),
          },
          {
            label: 'Thin, like a wire, bangle or cord',
            main: true,
            onClick: () => go({ step: 'draw-wire', view: FIT }),
          },
        ],
      };
    case 'check':
      return checkPrompt({ mark, go, refit, redraw });
    case 'touch-up':
      return {
        title: 'Fix small spots',
        help: 'Rub out bits of table, or paint back any of the piece that is missing. The pale part will be replaced by the background.',
        answers: [
          {
            label: 'Done fixing',
            main: true,
            // Not back to the check: refitting there would undo these touch-ups.
            onClick: () => go({ step: afterCheck(mark), view: FIT }),
          },
        ],
      };
    case 'ask-gap':
      return {
        title: 'Can you see the table through a gap in this piece?',
        help: 'Like the middle of a ring, or the space inside a handle. Tiny gaps in a weave are fine to leave.',
        answers: [
          {
            label: 'Yes, mark a gap',
            onClick: () => go({ step: 'draw-hole' }),
          },
          {
            label: 'No gaps left',
            main: true,
            onClick: () => go({ step: 'ask-wire', view: FIT }),
          },
        ],
      };
    case 'ask-wire':
      return {
        title: 'Does it have a wire, hook or cord that is still pale?',
        help: 'Anything pale will disappear. Chains are hard to trace, so it is usually best to let them go.',
        answers: [
          { label: 'Yes, trace it', onClick: () => go({ step: 'draw-wire' }) },
          {
            label: 'No, this piece is finished',
            main: true,
            onClick: () =>
              go({ step: 'ask-more', pieces: pieces + 1, view: FIT }),
          },
        ],
      };
    case 'ask-more':
      return {
        title: 'Is there another piece to keep?',
        help: 'Everything pale will be replaced by the background.',
        answers: [
          { label: 'Yes, next piece', onClick: () => go({ step: 'ask-kind' }) },
          {
            label: 'No, that is all of them',
            main: true,
            onClick: () => go({ step: 'ask-spot' }),
          },
        ],
      };
    case 'ask-spot':
      return {
        title: paper
          ? 'Is there anything inside your line that should not be there?'
          : 'Is there anything on top of a piece that should not be there?',
        help: 'A bit of thread, a crumb, a stray pen mark. Please leave real marks and wear, so buyers see the true piece.',
        answers: [
          { label: 'Yes, cover it', onClick: () => go({ step: 'draw-spot' }) },
          { label: 'No, make my photo', main: true, onClick: onMake },
        ],
      };
    default:
      return {
        title: 'Paint over what should not be there',
        help: 'Cover it completely, a little past its edges. It is filled in from right beside it.',
        answers: [{ label: 'Make my photo', main: true, onClick: onMake }],
      };
  }
}

/** The next question once a drawing is right. */
function afterCheck(mark: Mark | null): Step {
  if (mark?.tool === 'area') return 'ask-area';
  return mark?.tool === 'wire' ? 'ask-wire' : 'ask-gap';
}

function checkPrompt({
  mark,
  go,
  refit,
  redraw,
}: Pick<PromptProps, 'mark' | 'go' | 'refit' | 'redraw'>): {
  title: string;
  help: string;
  answers: Answer[];
} {
  const shared: Answer[] = [
    { label: 'Fix small spots', onClick: () => go({ step: 'touch-up' }) },
    { label: 'Draw it again', onClick: redraw },
  ];
  if (mark?.tool === 'area') {
    return {
      title: 'Is the whole piece in full color?',
      help: 'A little bare paper around it is just right. Nothing else should be in full color.',
      answers: [
        {
          label: 'Looks good',
          main: true,
          onClick: () => go({ step: 'ask-area', view: FIT }),
        },
        ...shared,
      ],
    };
  }
  if (mark?.tool === 'wire') {
    return {
      title: 'Slide the width until it just fits the wire',
      help: 'The wire should be in full color from side to side, with no table showing beside it. If the line missed the wire, draw it again with more taps.',
      answers: [
        {
          label: 'Looks good',
          main: true,
          onClick: () => go({ step: 'ask-wire', view: FIT }),
        },
        ...shared,
      ],
    };
  }
  const reach = mark?.reach ?? REACH;
  return {
    title: 'Does the green line follow the edge?',
    help: 'Look all the way around. If it wandered off, keep it closer to what you drew. If it stopped short, let it look further.',
    answers: [
      {
        label: 'Looks good',
        main: true,
        onClick: () => go({ step: 'ask-gap' }),
      },
      {
        label: 'Keep closer to my line',
        onClick: () => refit({ reach: Math.max(2, reach * 0.55) }),
      },
      {
        label: 'Look further',
        onClick: () => refit({ reach: Math.min(40, reach * 1.6) }),
      },
      ...shared,
    ],
  };
}

function Result({
  images,
  name,
  paper,
  options,
  disabled,
  preview,
  adjust,
}: {
  images: StudioImages;
  name: string;
  paper: boolean;
  options: StudioOptions;
  disabled: boolean;
  preview: (part: Partial<StudioOptions>) => void;
  adjust: (part: Partial<StudioOptions>) => void;
}): React.ReactElement {
  return (
    <>
      <Heading
        title="Compare it with the real piece"
        help="Hold it next to the screen if you can. Change anything that looks off."
      />
      <ResultCanvas raster={images.photo} />
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2 }}>
        {!paper && (
          <Choice
            label="How was it sitting?"
            value={options.shadow}
            choices={{
              flat: 'Lying flat',
              standing: 'Standing up',
              none: 'No shadow',
            }}
            onChange={(shadow) => adjust({ shadow })}
          />
        )}
        {!paper && (
          <Choice
            label="Purple or blue shine on the metal?"
            value={options.glare}
            choices={{
              none: 'No',
              copper: 'Yes, on copper',
              silver: 'Yes, on silver',
            }}
            onChange={(glare) => adjust({ glare })}
          />
        )}
        <Choice
          label="Background"
          value={options.background}
          choices={{ paper: 'Soft paper', white: 'Pure white' }}
          onChange={(background) => adjust({ background })}
        />
        <Choice
          label="Framing"
          value={options.framing}
          choices={{ trim: 'Centered', original: 'Same as my photo' }}
          onChange={(framing) => adjust({ framing })}
        />
      </Stack>
      <Stack
        direction="row"
        sx={{ flexWrap: 'wrap', columnGap: 4, rowGap: 1.5 }}
      >
        <Setting
          label={paper ? 'More to less contrast' : 'Darker to brighter'}
          value={options.brightness}
          min={0.6}
          max={2}
          step={0.05}
          onChange={(brightness) => preview({ brightness })}
          onCommit={(brightness) => adjust({ brightness })}
        />
        <Setting
          label="Cooler to warmer"
          value={options.warmth}
          min={-1}
          max={1}
          step={0.1}
          onChange={(warmth) => preview({ warmth })}
          onCommit={(warmth) => adjust({ warmth })}
        />
        {!paper && (
          <Setting
            label="Shadow, lighter to darker"
            value={options.shadowStrength}
            min={0}
            max={1}
            step={0.05}
            onChange={(shadowStrength) => preview({ shadowStrength })}
            onCommit={(shadowStrength) => adjust({ shadowStrength })}
          />
        )}
      </Stack>
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1.5 }}>
        <Button
          variant="contained"
          disabled={disabled}
          onClick={() => save(images.photo, `${name}-studio.jpg`, 'image/jpeg')}
        >
          Download photo
        </Button>
        <Button
          variant="outlined"
          disabled={disabled}
          onClick={() => save(images.cutout, `${name}-cutout.png`, 'image/png')}
        >
          Download cutout (clear background)
        </Button>
      </Stack>
      <Typography variant="body2" color="textSecondary">
        A fair way to describe the result: “Real photo, background{' '}
        {paper ? 'cleaned up' : 'replaced'}.”
      </Typography>
    </>
  );
}

function Zoom({
  view,
  onChange,
}: {
  view: View;
  onChange: (view: View) => void;
}): React.ReactElement {
  const smaller = [...ZOOMS].reverse().find((z) => z < view.zoom - 0.01);
  const larger = ZOOMS.find((z) => z > view.zoom + 0.01);
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
      <Button
        size="small"
        variant="outlined"
        aria-label="Zoom out"
        disabled={!smaller}
        onClick={() => smaller && onChange({ zoom: smaller })}
      >
        −
      </Button>
      <Typography variant="body2" sx={{ minWidth: 44, textAlign: 'center' }}>
        {Math.round(view.zoom * 100)}%
      </Typography>
      <Button
        size="small"
        variant="outlined"
        aria-label="Zoom in"
        disabled={!larger}
        onClick={() => larger && onChange({ zoom: larger })}
      >
        +
      </Button>
    </Stack>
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
      <Typography
        variant="caption"
        color="textSecondary"
        sx={{ display: 'block', mb: 0.5 }}
      >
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
