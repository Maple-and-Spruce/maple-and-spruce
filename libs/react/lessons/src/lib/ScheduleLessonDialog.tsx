'use client';

/**
 * ScheduleLessonDialog — create a single first-lesson booking OR a
 * recurring series with preview + per-date skip checkboxes.
 *
 * Signals idiom (matches post-#287 pattern): `useSignals()` runtime hook,
 * `useSignal` per field, `useComputed` for derived state (preview dates,
 * validation errors).
 */

import { useCallback, useEffect } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  FormControlLabel,
  FormHelperText,
  InputLabel,
  MenuItem,
  Radio,
  RadioGroup,
  Select,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { DateTimePicker } from '@mui/x-date-pickers/DateTimePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { PickerDay, type PickerDayProps } from '@mui/x-date-pickers/PickerDay';
import type {
  BlockStrategy,
  CreateLessonInput,
  CreateLessonSeriesInput,
  Instructor,
  LessonBlock,
  RoomId,
  StudentLessonSchedule,
} from '@maple/ts/domain';
import {
  DEFAULT_LESSON_ROOM,
  lessonFitsBlock,
  errorMessageFor,
  nextTimeInBlock,
  planBlockAttribution,
  snapToBlock,
  weekdayIndexInZone,
  zonedDateKey,
  DEFAULT_LESSON_TIME_ZONE,
} from '@maple/ts/domain';
import { lessonSeriesValidation, lessonValidation } from '@maple/ts/validation';
import {
  batch,
  useComputed,
  useSignal,
  useSignals,
} from '@maple/react/signals';
import { RoomAvailability, RoomSelect } from '@maple/react/rooms';
import { generateWeeklyDates, type SeriesCadence } from './series-dates';
import { formatBlockOption } from './block-format';
import { BlockAttributionChoice } from './BlockAttributionChoice';
import { OnlineLessonSwitch } from './OnlineLessonSwitch';
import { TeacherOverlap } from './TeacherOverlap';

type Mode = 'single' | 'series';
type EndType = 'count' | 'date';

interface ScheduleLessonDialogProps {
  open: boolean;
  onClose: () => void;
  studentId: string;
  /** Default teacher (student's primary teacher). Can be overridden per lesson. */
  defaultTeacherId: string;
  /** For the teacher dropdown. */
  instructors: Instructor[];
  /** All lesson blocks; the dialog filters to the chosen teacher (legacy #689). A
   *  lesson must be attributed to one of its teacher's blocks. */
  blocks: LessonBlock[];
  /** Default lesson length in minutes (30, 45, 60). */
  defaultDurationMinutes?: 30 | 45 | 60;
  /**
   * The student's standing weekly slot, if any. Its block and time of day are
   * the best guess for a new lesson, so the dialog opens on them.
   */
  standingSchedule?: Pick<
    StudentLessonSchedule,
    'teacherId' | 'blockId' | 'startMinutes'
  >;
  /**
   * When the student already has lessons. The default date passes over those
   * days, so a makeup does not land on top of a regular lesson.
   */
  bookedAt?: Date[];
  /** Names the student in an overlapping lesson, when known. */
  studentName?: (studentId: string) => string | undefined;
  /** "Now", for stories and tests. Defaults to the real clock. */
  now?: Date;
  onCreateSingle: (input: ScheduleSingleInput) => Promise<unknown>;
  onCreateSeries: (input: ScheduleSeriesInput) => Promise<unknown>;
  isSubmitting?: boolean;
}

/**
 * A lesson to create, plus how to attribute it when no block covers its time
 * (legacy #835). The server accepts the strategy on both create calls.
 */
export type ScheduleSingleInput = CreateLessonInput & {
  blockStrategy?: BlockStrategy;
};
export type ScheduleSeriesInput = CreateLessonSeriesInput & {
  blockStrategy?: BlockStrategy;
};

const DURATION_OPTIONS = [30, 45, 60] as const;

function startOfNextHour(now: Date): Date {
  const next = new Date(now);
  next.setHours(now.getHours() + 1, 0, 0, 0);
  return next;
}

/** Does a calendar day (picker-local) fall on the block's day? */
function isBlockDay(day: Date, block: LessonBlock | undefined): boolean {
  if (!block) return true;
  if (block.onDate) {
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(
      2,
      '0',
    )}-${String(day.getDate()).padStart(2, '0')}`;
    return key === block.onDate;
  }
  return day.getDay() === block.dayOfWeek;
}

/**
 * Calendar day that de-emphasises days outside the block. Dimmed, not
 * disabled: a makeup on another day is still allowed, as a one-off block.
 */
function BlockDay(props: PickerDayProps & { block?: LessonBlock }) {
  const { block, day, ...rest } = props;
  const outside = !isBlockDay(day, block);
  return (
    <PickerDay
      {...rest}
      day={day}
      data-block-day={outside ? 'outside' : 'inside'}
      sx={outside ? { opacity: 0.45 } : { fontWeight: 600 }}
    />
  );
}

/**
 * A date field passes through values that are not dates while someone types
 * (the day "05" is "0" for a keystroke). Formatting one throws, so the block
 * checks wait for a real date.
 */
function isRealDate(d: Date): boolean {
  return !Number.isNaN(d.getTime());
}

function formatMoveTarget(d: Date): string {
  return d.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatPreviewDate(d: Date): string {
  return d.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function ScheduleLessonDialog({
  open,
  onClose,
  studentId,
  defaultTeacherId,
  instructors,
  blocks,
  defaultDurationMinutes = 30,
  standingSchedule,
  bookedAt,
  studentName,
  now: nowProp,
  onCreateSingle,
  onCreateSeries,
  isSubmitting = false,
}: ScheduleLessonDialogProps) {
  useSignals();

  const clock = (): Date => nowProp ?? new Date();
  /** Days the student already has a lesson, in the shop timezone. */
  const bookedDates = new Set(
    (bookedAt ?? []).map((d) => zonedDateKey(d, DEFAULT_LESSON_TIME_ZONE)),
  );

  /**
   * A teacher's blocks, less one-off blocks whose date has passed. Each makeup
   * outside the usual hours leaves a one-off behind, and listing them forever
   * would bury the weekly blocks the list is for.
   */
  const todayKey = zonedDateKey(clock(), DEFAULT_LESSON_TIME_ZONE);
  const blocksForTeacher = (tid: string) =>
    blocks.filter(
      (b) => b.teacherId === tid && (!b.onDate || b.onDate >= todayKey),
    );

  /** The student's usual time of day, when it is with this teacher. */
  const preferredMinutesFor = (tid: string): number | undefined =>
    standingSchedule?.teacherId === tid
      ? standingSchedule.startMinutes
      : undefined;

  /**
   * The block and time a new lesson should open on. The old default was
   * "the next hour", which only fitted a block if the dialog happened to be
   * opened during one, so it mostly opened on a warning. This starts from a
   * time the block already accepts instead:
   *
   *   - the student's standing block, at their usual time, or
   *   - whichever of the teacher's blocks comes up soonest, at its start,
   *
   * on the first day that is not already booked.
   */
  const defaultsFor = (
    tid: string,
    duration: number,
  ): { blockId: string; at: Date } => {
    const now = clock();
    const teacherBlocks = blocksForTeacher(tid);
    const standing =
      standingSchedule?.teacherId === tid
        ? teacherBlocks.find((b) => b.id === standingSchedule.blockId)
        : undefined;
    const candidates = standing ? [standing] : teacherBlocks;
    let best: { blockId: string; at: Date } | undefined;
    for (const b of candidates) {
      const at = nextTimeInBlock(b, {
        from: now,
        durationMinutes: duration,
        preferredStartMinutes: preferredMinutesFor(tid),
        skipDates: bookedDates,
      });
      if (at && (!best || at.getTime() < best.at.getTime())) {
        best = { blockId: b.id, at };
      }
    }
    if (best) return best;
    // Nothing fits within the search window. Keep the old single-block
    // auto-select so the teacher still sees which block applies.
    return {
      blockId: teacherBlocks.length === 1 ? teacherBlocks[0].id : '',
      at: startOfNextHour(now),
    };
  };

  // ============================================================
  // SHARED FIELDS
  // ============================================================
  const initial = defaultsFor(defaultTeacherId, defaultDurationMinutes);
  const mode = useSignal<Mode>('single');
  const teacherId = useSignal(defaultTeacherId);
  const blockId = useSignal(initial.blockId);
  const durationMinutes = useSignal<30 | 45 | 60>(defaultDurationMinutes);
  const room = useSignal<RoomId>(DEFAULT_LESSON_ROOM);
  const onlineSwitch = useSignal(false);
  /** Held online: no room, no block. Lessons go online one at a time. */
  const online = useComputed(
    () => mode.value === 'single' && onlineSwitch.value,
  );
  const notes = useSignal('');
  /** How to attribute the lesson when no block covers it (legacy #835). */
  const blockStrategy = useSignal<BlockStrategy | undefined>(undefined);

  // Single-mode
  const scheduledAt = useSignal<Date>(initial.at);

  // Series-mode
  const seriesStart = useSignal<Date>(initial.at);
  const cadence = useSignal<SeriesCadence>('weekly');
  const endType = useSignal<EndType>('count');
  const count = useSignal<number>(8);
  const endDate = useSignal<Date>(
    (() => {
      const d = new Date(clock());
      d.setDate(d.getDate() + 60);
      return d;
    })(),
  );
  /** Per-previewed-date skip flag, keyed by ISO timestamp. */
  const skipped = useSignal<Record<string, boolean>>({});

  // UI state
  const showValidationErrors = useSignal(false);
  const submitError = useSignal<string | null>(null);

  // ============================================================
  // RESET ON OPEN
  // ============================================================
  useEffect(() => {
    if (!open) return;
    const start = defaultsFor(defaultTeacherId, defaultDurationMinutes);
    batch(() => {
      mode.value = 'single';
      teacherId.value = defaultTeacherId;
      blockId.value = start.blockId;
      blockStrategy.value = undefined;
      durationMinutes.value = defaultDurationMinutes;
      room.value = DEFAULT_LESSON_ROOM;
      onlineSwitch.value = false;
      notes.value = '';
      scheduledAt.value = start.at;
      seriesStart.value = start.at;
      cadence.value = 'weekly';
      endType.value = 'count';
      count.value = 8;
      const d = new Date(clock());
      d.setDate(d.getDate() + 60);
      endDate.value = d;
      skipped.value = {};
      showValidationErrors.value = false;
      submitError.value = null;
    });
    // oxlint-disable-next-line react/exhaustive-deps
  }, [open, defaultTeacherId, defaultDurationMinutes]);

  // ============================================================
  // KEEPING THE TIME AND THE BLOCK IN STEP
  // ============================================================
  /** The time being edited: the lesson, or the first of the series. */
  const currentStart = (): Date =>
    mode.value === 'single' ? scheduledAt.value : seriesStart.value;
  const setCurrentStart = (d: Date): void => {
    if (mode.value === 'single') scheduledAt.value = d;
    else seriesStart.value = d;
  };

  /** Whether the time being edited already sits in the block. A half-typed date does not. */
  const fitsNow = (b: LessonBlock): boolean =>
    isRealDate(currentStart()) &&
    lessonFitsBlock(currentStart(), durationMinutes.value, b);

  /** Where the current time would move to sit inside a block. */
  const snapTargetFor = (b: LessonBlock | undefined): Date | undefined =>
    b
      ? snapToBlock(currentStart(), b, {
          durationMinutes: durationMinutes.value,
          now: clock(),
          skipDates: mode.value === 'single' ? bookedDates : undefined,
        })
      : undefined;

  /**
   * Picking a block moves the lesson onto it, so the two fields never
   * disagree by default. A time that already fits is left alone.
   */
  const chooseBlock = (id: string): void => {
    const b = blocks.find((x) => x.id === id);
    batch(() => {
      blockId.value = id;
      blockStrategy.value = undefined;
      if (b && !fitsNow(b)) {
        const target = snapTargetFor(b);
        if (target) setCurrentStart(target);
      }
    });
  };

  /**
   * Picking a time re-points the block at one that covers it, when the
   * teacher has one. A time no block covers keeps the block, and the
   * dialog offers a way to make room.
   */
  const chooseTime = (d: Date): void => {
    batch(() => {
      setCurrentStart(d);
      blockStrategy.value = undefined;
      if (!isRealDate(d)) return;
      const current = blocks.find((x) => x.id === blockId.value);
      if (current && lessonFitsBlock(d, durationMinutes.value, current)) return;
      const covering = blocksForTeacher(teacherId.value).find((b) =>
        lessonFitsBlock(d, durationMinutes.value, b),
      );
      if (covering) blockId.value = covering.id;
    });
  };

  const chooseTeacher = (tid: string): void => {
    const start = defaultsFor(tid, durationMinutes.value);
    batch(() => {
      teacherId.value = tid;
      blockId.value = start.blockId;
      blockStrategy.value = undefined;
      const b = blocks.find((x) => x.id === start.blockId);
      if (!online.value && b && !fitsNow(b)) {
        const target = snapTargetFor(b);
        if (target) setCurrentStart(target);
      }
    });
  };

  // ============================================================
  // SERIES PREVIEW (derived)
  // ============================================================
  const previewDates = useComputed(() => {
    if (mode.value !== 'series') return [] as Date[];
    return generateWeeklyDates({
      start: seriesStart.value,
      cadence: cadence.value,
      count: endType.value === 'count' ? count.value : undefined,
      end: endType.value === 'date' ? endDate.value : undefined,
    });
  });

  const keptDates = useComputed(() =>
    previewDates.value.filter((d) => !skipped.value[d.toISOString()]),
  );

  // ============================================================
  // VALIDATION (per-mode)
  // ============================================================
  const singleValidation = useComputed(() =>
    lessonValidation({
      studentId,
      teacherId: teacherId.value,
      scheduledAt: scheduledAt.value,
      durationMinutes: durationMinutes.value,
      status: 'scheduled',
      notes: notes.value || undefined,
    }),
  );

  const seriesVal = useComputed(() =>
    lessonSeriesValidation({
      studentId,
      teacherId: teacherId.value,
      durationMinutes: durationMinutes.value,
      scheduledAts: keptDates.value,
      notes: notes.value || undefined,
    }),
  );

  // Block attribution (legacy #689, legacy #835). Every lesson sits inside a block.
  // A time inside the chosen block is the normal case. A time outside it is
  // not a dead end: the dialog offers to move it in, or to make room for it
  // (a one-off block for that date, or a wider block), and saving waits until
  // one of those is true. The server would refuse anything else.
  const selectedBlock = useComputed(() =>
    blocksForTeacher(teacherId.value).find((b) => b.id === blockId.value),
  );
  const datesToCheck = useComputed(() =>
    (mode.value === 'single' ? [scheduledAt.value] : keptDates.value).filter(
      isRealDate,
    ),
  );
  const outsideSelected = useComputed(() => {
    const b = selectedBlock.value;
    if (!b) return datesToCheck.value;
    return datesToCheck.value.filter(
      (d) => !lessonFitsBlock(d, durationMinutes.value, b),
    );
  });
  /** What could make room, worked out only when the chosen block does not fit. */
  const plan = useComputed(() => {
    if (outsideSelected.value.length === 0) return undefined;
    const first = datesToCheck.value[0];
    if (!first) return undefined;
    return planBlockAttribution(blocks, {
      teacherId: teacherId.value,
      scheduledAt: first,
      durationMinutes: durationMinutes.value,
      recurring: mode.value === 'series',
    });
  });
  /** The block the lesson will be saved against, if one covers it. */
  const effectiveBlockId = useComputed<string | undefined>(() => {
    if (selectedBlock.value && outsideSelected.value.length === 0) {
      return selectedBlock.value.id;
    }
    const covering = plan.value?.fits;
    if (!covering) return undefined;
    const all = datesToCheck.value.every((d) =>
      lessonFitsBlock(d, durationMinutes.value, covering),
    );
    return all ? covering.id : undefined;
  });
  const offerChoice = useComputed(
    () =>
      !effectiveBlockId.value && !!plan.value && !plan.value.fits,
  );
  const activeStrategy = useComputed(() =>
    offerChoice.value ? blockStrategy.value : undefined,
  );
  const blockError = useComputed<string | null>(() =>
    online.value || effectiveBlockId.value || activeStrategy.value
      ? null
      : 'Move the lesson into the block, or choose how to fit it in.',
  );

  const isValid = useComputed(
    () =>
      (mode.value === 'single'
        ? singleValidation.value.isValid()
        : seriesVal.value.isValid()) && !blockError.value,
  );

  const errorFor = (field: string): string | null => {
    if (!showValidationErrors.value) return null;
    const errs =
      mode.value === 'single'
        ? singleValidation.value.getErrors(field)
        : seriesVal.value.getErrors(field);
    return errs?.[0] ?? null;
  };

  // ============================================================
  // SUBMIT
  // ============================================================
  const handleSubmit = useCallback(async () => {
    showValidationErrors.value = true;

    if (!isValid.value) return;
    if (isSubmitting) return;

    submitError.value = null;
    // A block the lesson already fits is named; otherwise the chosen way to
    // make room is sent and the server creates or widens the block.
    const attribution = effectiveBlockId.value
      ? { blockId: effectiveBlockId.value }
      : { blockId: '', blockStrategy: activeStrategy.value };

    try {
      if (mode.value === 'single') {
        const input: ScheduleSingleInput = {
          studentId,
          teacherId: teacherId.value,
          // An online lesson has neither a block nor a room.
          ...(online.value
            ? { virtual: true, blockId: null }
            : { ...attribution, room: room.value }),
          scheduledAt: scheduledAt.value,
          durationMinutes: durationMinutes.value,
          status: 'scheduled',
          notes: notes.value || undefined,
        };
        await onCreateSingle(input);
      } else {
        const input: ScheduleSeriesInput = {
          studentId,
          teacherId: teacherId.value,
          ...attribution,
          durationMinutes: durationMinutes.value,
          scheduledAts: keptDates.value,
          room: room.value,
          notes: notes.value || undefined,
        };
        await onCreateSeries(input);
      }
      onClose();
    } catch (error: unknown) {
      submitError.value =
        errorMessageFor(error, 'Failed to schedule lessons');
    }
    // oxlint-disable-next-line react/exhaustive-deps
  }, [isSubmitting, studentId, onCreateSingle, onCreateSeries, onClose]);

  // Render-time helpers for the block section.
  const moveIntoBlock = (): void => {
    const b = selectedBlock.value;
    if (b) chooseBlock(b.id);
  };
  const moveTarget =
    selectedBlock.value && outsideSelected.value.length > 0
      ? snapTargetFor(selectedBlock.value)
      : undefined;
  const firstDate = datesToCheck.value[0];
  const dayPicker = {
    day: (props: PickerDayProps) => (
      <BlockDay
        {...props}
        block={online.value ? undefined : selectedBlock.value}
      />
    ),
  };

  // ============================================================
  // RENDER
  // ============================================================
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Schedule lessons</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
          {submitError.value && (
            <Alert severity="error" onClose={() => (submitError.value = null)}>
              {submitError.value}
            </Alert>
          )}

          <ToggleButtonGroup
            exclusive
            fullWidth
            value={mode.value}
            onChange={(_, next) => {
              if (next) mode.value = next as Mode;
            }}
            aria-label="Schedule mode"
          >
            <ToggleButton value="single" aria-label="Single lesson">
              Single lesson
            </ToggleButton>
            <ToggleButton value="series" aria-label="Recurring series">
              Recurring series
            </ToggleButton>
          </ToggleButtonGroup>

          {mode.value === 'single' && (
            <OnlineLessonSwitch
              checked={onlineSwitch.value}
              onChange={(next) => (onlineSwitch.value = next)}
            />
          )}

          <LocalizationProvider dateAdapter={AdapterDateFns}>
            {mode.value === 'single' ? (
              <>
                <DateTimePicker
                  label="Date & time"
                  value={scheduledAt.value}
                  onChange={(v) => {
                    if (v) chooseTime(v);
                  }}
                  slots={dayPicker}
                  slotProps={{
                    textField: {
                      fullWidth: true,
                      required: true,
                      error: !!errorFor('scheduledAt'),
                      helperText: errorFor('scheduledAt') ?? undefined,
                    },
                  }}
                />
                {/* Lessons occupy a room: surface that day's
                    availability, and say an overlap won't save (the
                    server refuses it). */}
                {!online.value && (
                  <RoomAvailability
                    overlapRefused
                    room={room.value}
                    start={scheduledAt.value}
                    end={
                      new Date(
                        scheduledAt.value.getTime() +
                          durationMinutes.value * 60_000,
                      )
                    }
                  />
                )}
              </>
            ) : (
              <>
                <DateTimePicker
                  label="Series start (date & time)"
                  value={seriesStart.value}
                  onChange={(v) => {
                    if (v) chooseTime(v);
                  }}
                  slots={dayPicker}
                  slotProps={{
                    textField: { fullWidth: true, required: true },
                  }}
                />
                <FormControl fullWidth>
                  <InputLabel id="cadence-label">Cadence</InputLabel>
                  <Select
                    labelId="cadence-label"
                    label="Cadence"
                    value={cadence.value}
                    onChange={(e) =>
                      (cadence.value = e.target.value as SeriesCadence)
                    }
                  >
                    <MenuItem value="weekly">Weekly</MenuItem>
                    <MenuItem value="biweekly">Every other week</MenuItem>
                  </Select>
                </FormControl>
                <FormControl>
                  <RadioGroup
                    row
                    value={endType.value}
                    onChange={(e) =>
                      (endType.value = e.target.value as EndType)
                    }
                  >
                    <FormControlLabel
                      value="count"
                      control={<Radio />}
                      label="Number of sessions"
                    />
                    <FormControlLabel
                      value="date"
                      control={<Radio />}
                      label="End on date"
                    />
                  </RadioGroup>
                </FormControl>
                {endType.value === 'count' ? (
                  <TextField
                    label="Number of sessions"
                    type="number"
                    value={count.value}
                    onChange={(e) => {
                      const n = parseInt(e.target.value, 10);
                      count.value = Number.isFinite(n) ? n : 0;
                    }}
                    fullWidth
                    slotProps={{
                      htmlInput: { min: 1, max: 260 }
                    }}
                  />
                ) : (
                  <DateTimePicker
                    label="End date"
                    value={endDate.value}
                    onChange={(v) => {
                      if (v) endDate.value = v;
                    }}
                    slotProps={{ textField: { fullWidth: true } }}
                  />
                )}
              </>
            )}
          </LocalizationProvider>

          <FormControl fullWidth error={!!errorFor('teacherId')}>
            <InputLabel id="teacher-label">Teacher</InputLabel>
            <Select
              labelId="teacher-label"
              label="Teacher"
              value={teacherId.value}
              onChange={(e) => chooseTeacher(e.target.value)}
            >
              {instructors.map((i) => (
                <MenuItem key={i.id} value={i.id}>
                  {i.name}
                  {i.id === defaultTeacherId ? ' (primary)' : ''}
                </MenuItem>
              ))}
            </Select>
            <FormHelperText>
              {errorFor('teacherId') ??
                'Override for a substitute on a one-off lesson.'}
            </FormHelperText>
          </FormControl>

          {open && (
            <TeacherOverlap
              teacherId={teacherId.value}
              teacherName={
                instructors.find((i) => i.id === teacherId.value)?.name
              }
              starts={datesToCheck.value}
              durationMinutes={durationMinutes.value}
              room={online.value ? null : room.value}
              studentName={studentName}
            />
          )}

          {/* Block attribution (legacy #689, legacy #835). The lesson must sit inside
              one of the teacher's blocks. A time outside is offered a one-click
              move back in, or a way to make room for it, instead of a refusal. */}
          {!online.value && blocksForTeacher(teacherId.value).length > 0 && (
            <FormControl
              fullWidth
              error={showValidationErrors.value && !!blockError.value}
            >
              <InputLabel id="block-label">Block</InputLabel>
              <Select
                labelId="block-label"
                label="Block"
                value={blockId.value}
                onChange={(e) => chooseBlock(e.target.value)}
              >
                {blocksForTeacher(teacherId.value).map((b) => (
                  <MenuItem key={b.id} value={b.id}>
                    {formatBlockOption(b)}
                    {b.label ? ` — ${b.label}` : ''}
                  </MenuItem>
                ))}
              </Select>
              <FormHelperText>
                {(showValidationErrors.value && blockError.value) ||
                  'Picking a block moves the lesson onto its day.'}
              </FormHelperText>
            </FormControl>
          )}

          {!online.value && selectedBlock.value && outsideSelected.value.length > 0 && (
            <Alert
              severity="info"
              action={
                moveTarget ? (
                  <Button
                    color="inherit"
                    size="small"
                    sx={{ whiteSpace: 'nowrap' }}
                    onClick={() => moveIntoBlock()}
                  >
                    Move to {formatMoveTarget(moveTarget)}
                  </Button>
                ) : undefined
              }
            >
              {mode.value === 'single'
                ? `This time is outside ${formatBlockOption(selectedBlock.value)}.`
                : `${outsideSelected.value.length} of these times fall outside ${formatBlockOption(selectedBlock.value)}.`}
            </Alert>
          )}

          {!online.value && blocksForTeacher(teacherId.value).length === 0 && !offerChoice.value && (
            <Alert severity="info">
              This teacher has no lesson blocks yet.
            </Alert>
          )}

          {!online.value && offerChoice.value && plan.value && firstDate && (
            <BlockAttributionChoice
              plan={plan.value}
              weekday={weekdayIndexInZone(firstDate, DEFAULT_LESSON_TIME_ZONE)}
              recurring={mode.value === 'series'}
              value={blockStrategy.value}
              onChange={(next) => (blockStrategy.value = next)}
            />
          )}

          {/* With no block field to carry it, say why saving did nothing. */}
          {showValidationErrors.value &&
            blockError.value &&
            blocksForTeacher(teacherId.value).length === 0 && (
              <Alert severity="error">{blockError.value}</Alert>
            )}

          <FormControl fullWidth error={!!errorFor('durationMinutes')}>
            <InputLabel id="duration-label">Duration</InputLabel>
            <Select
              labelId="duration-label"
              label="Duration"
              value={durationMinutes.value}
              onChange={(e) =>
                (durationMinutes.value = e.target.value as 30 | 45 | 60)
              }
            >
              {DURATION_OPTIONS.map((d) => (
                <MenuItem key={d} value={d}>
                  {d} minutes
                </MenuItem>
              ))}
            </Select>
            {errorFor('durationMinutes') && (
              <FormHelperText>{errorFor('durationMinutes')}</FormHelperText>
            )}
          </FormControl>

          {!online.value && (
            <RoomSelect
              value={room.value}
              onChange={(next) => (room.value = next)}
            />
          )}

          <TextField
            label="Notes"
            value={notes.value}
            onChange={(e) => (notes.value = e.target.value)}
            multiline
            rows={2}
            fullWidth
            helperText={errorFor('notes') ?? 'Optional'}
            error={!!errorFor('notes')}
          />

          {mode.value === 'series' && (
            <>
              <Divider />
              <Box
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <Typography variant="overline" color="textSecondary">
                  Preview ({keptDates.value.length} of{' '}
                  {previewDates.value.length})
                </Typography>
                <Chip
                  label={`Will create ${keptDates.value.length} lesson${
                    keptDates.value.length === 1 ? '' : 's'
                  }`}
                  color="primary"
                  size="small"
                />
              </Box>
              {previewDates.value.length === 0 ? (
                <Alert severity="warning">
                  No dates generated. Check the start date, cadence, and end.
                </Alert>
              ) : (
                <Box
                  sx={{
                    maxHeight: 260,
                    overflowY: 'auto',
                    border: '1px solid',
                    borderColor: 'divider',
                    borderRadius: 1,
                  }}
                >
                  {previewDates.value.map((d) => {
                    const key = d.toISOString();
                    const isSkipped = !!skipped.value[key];
                    return (
                      <Box
                        key={key}
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1,
                          px: 1,
                          py: 0.5,
                          borderBottom: '1px solid',
                          borderColor: 'divider',
                          '&:last-of-type': { borderBottom: 'none' },
                          opacity: isSkipped ? 0.5 : 1,
                          textDecoration: isSkipped ? 'line-through' : 'none',
                        }}
                      >
                        <Checkbox
                          checked={!isSkipped}
                          onChange={(e) => {
                            skipped.value = {
                              ...skipped.value,
                              [key]: !e.target.checked,
                            };
                          }}
                          slotProps={{
                            input: {
                              'aria-label': `Include ${formatPreviewDate(d)}`,
                            }
                          }}
                        />
                        <Typography variant="body2">
                          {formatPreviewDate(d)}
                        </Typography>
                      </Box>
                    );
                  })}
                </Box>
              )}
              {showValidationErrors.value && errorFor('scheduledAts') && (
                <Alert severity="error">{errorFor('scheduledAts')}</Alert>
              )}
            </>
          )}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button
          onClick={handleSubmit}
          variant="contained"
          disabled={isSubmitting}
        >
          {isSubmitting
            ? 'Saving...'
            : mode.value === 'single'
              ? 'Schedule lesson'
              : `Schedule ${keptDates.value.length} lesson${
                  keptDates.value.length === 1 ? '' : 's'
                }`}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
