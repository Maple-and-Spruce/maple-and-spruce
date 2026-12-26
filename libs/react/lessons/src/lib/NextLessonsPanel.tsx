'use client';

/**
 * The five minutes at the end of a lesson (#158).
 *
 * Katie books the student's next four lessons and takes payment, about one
 * lesson in four, standing with the family. So this shows only what she needs
 * to confirm — the four dates and what they cost — and one button. Everything
 * else about the student lives on the other tabs.
 *
 * A lesson already on the calendar has the same ⋮ menu as every other tab
 * (`lessonActions`). A date that is only proposed is not a lesson yet, so it
 * can only be changed or skipped before booking.
 *
 * Presentational: the page owns booking and payment, and passes the result of
 * `buildNextLessons` in.
 */
import { useState, type ReactNode } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  List,
  ListItem,
  ListItemText,
  Paper,
  Skeleton,
  Stack,
  Typography,
} from '@mui/material';
import { DateTimePicker } from '@mui/x-date-pickers/DateTimePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { SCHEDULE_TIME_ZONE } from '@maple/ts/domain';
import type { RequestState } from '@maple/ts/domain';
import type { Lesson, NextLessonItem, NextLessonsView } from '@maple/ts/domain';
import type { LessonActionHandlers } from './lesson-actions';
import { LessonActionsMenu } from './LessonActionsMenu';
import { TeacherOverlap, type TeacherOverlapProps } from './TeacherOverlap';

export interface NextLessonsPanelProps {
  viewState: RequestState<NextLessonsView>;
  /** What one lesson of each item's length costs; 0 when no rate is set. */
  priceOf: (item: NextLessonItem) => number;
  /** Hope students are billed through EMA: book only, never charge. */
  isHope: boolean;
  /** The linked card, described ("Visa ••4242"); undefined when there is none. */
  cardLabel?: string;
  /** Why the server would refuse a card charge, such as an inactive student. */
  chargeBlocked?: string;
  busy: boolean;
  /**
   * The weekly time these dates would be booked in, to warn when the teacher
   * already has a lesson on one of them. Omit when there is no weekly time.
   */
  overlapCheck?: Pick<
    TeacherOverlapProps,
    'teacherId' | 'teacherName' | 'durationMinutes' | 'room' | 'studentName'
  >;
  error?: string | null;
  /**
   * What just happened, after a successful booking or payment. While it is
   * set the panel shows only this: proposing the *following* four with a
   * second Charge button straight after a payment invites charging twice.
   */
  notice?: string | null;
  /** Dismiss the notice and propose the next lessons again. */
  onBookMore: () => void;
  onMove: (item: NextLessonItem, to: Date) => void;
  /**
   * Push this lesson and every later one back a week (Katie is out, the family
   * is away). Omit to leave the Change dialog as a plain move.
   */
  onPushBack?: (item: NextLessonItem) => void;
  /** The booked lesson behind an item, so it gets the shared ⋮ menu. */
  lessonOf?: (lessonId: string) => Lesson | undefined;
  /** The ⋮ menu for booked lessons, the same one every tab shows. */
  lessonActions?: LessonActionHandlers;
  now?: Date;
  onCharge: () => void;
  onInvoice: () => void;
  onBook: () => void;
  onSetWeeklyTime: () => void;
}

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function formatWhen(at: Date): string {
  return at.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: SCHEDULE_TIME_ZONE,
  });
}

/** "Oct 6, Nov 3 and Nov 17", in the studio's timezone. */
function dateList(items: NextLessonItem[]): string {
  const labels = items.map((item) =>
    item.scheduledAt.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      timeZone: SCHEDULE_TIME_ZONE,
    })
  );
  if (labels.length <= 1) return labels.join('');
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

export function NextLessonsPanel({
  viewState,
  priceOf,
  isHope,
  cardLabel,
  chargeBlocked,
  busy,
  overlapCheck,
  error,
  notice,
  onMove,
  onPushBack,
  lessonOf,
  lessonActions,
  now = new Date(),
  onCharge,
  onInvoice,
  onBook,
  onSetWeeklyTime,
  onBookMore,
}: NextLessonsPanelProps) {
  const [moving, setMoving] = useState<NextLessonItem | null>(null);
  const [moveTo, setMoveTo] = useState<Date | null>(null);
  /** Money moves only after a second, deliberate press. */
  const [confirming, setConfirming] = useState<'charge' | 'invoice' | null>(
    null
  );

  if (viewState.status === 'idle' || viewState.status === 'loading') {
    return (
      <Paper variant="outlined" sx={{ p: 2 }} aria-busy="true">
        <Skeleton variant="text" width="40%" />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} variant="text" height={36} />
        ))}
        <Skeleton variant="rectangular" height={40} width={240} sx={{ mt: 2 }} />
      </Paper>
    );
  }

  if (viewState.status === 'error') {
    return (
      <>
        {/* What happened to a payment matters more than the reload after it. */}
        {(error || notice) && (
          <Alert severity={error ? 'error' : 'success'} sx={{ mb: 2 }}>
            {error ?? notice}
          </Alert>
        )}
        <Alert severity="error">
          Could not load the next lessons: {viewState.error}
        </Alert>
      </>
    );
  }

  if (notice) {
    return (
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Alert severity="success" sx={{ mb: 2 }}>
          {notice}
        </Alert>
        <Button onClick={onBookMore}>Book more lessons</Button>
      </Paper>
    );
  }

  const { items, noSlot } = viewState.data;
  const proposed = items.filter((i) => !i.lessonId);
  const toBook = proposed.length;
  const totalCents = items.reduce((sum, item) => sum + priceOf(item), 0);
  const hasRate = items.length > 0 && items.every((item) => priceOf(item) > 0);

  if (items.length === 0) {
    return (
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography sx={{ mb: 2 }}>
          {noSlot
            ? 'No weekly time is set, so there are no lessons to propose.'
            : 'No lessons left to book in this weekly time.'}
        </Typography>
        {noSlot && (
          <Button variant="contained" onClick={onSetWeeklyTime}>
            Set a weekly time
          </Button>
        )}
      </Paper>
    );
  }

  const count = items.length;
  const lessonWord = count === 1 ? 'lesson' : 'lessons';

  let actions: ReactNode;
  if (isHope) {
    actions =
      toBook === 0 ? (
        <Typography color="textSecondary">
          These lessons are all on the calendar.
        </Typography>
      ) : (
        <Button variant="contained" disabled={busy} onClick={onBook}>
          {`Book ${toBook} ${toBook === 1 ? 'lesson' : 'lessons'}`}
        </Button>
      );
  } else if (!hasRate) {
    actions = (
      <Alert severity="warning">
        No lesson rate is set for this student, so there is nothing to charge.
      </Alert>
    );
  } else if (cardLabel) {
    actions = (
      <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
        {chargeBlocked && <Typography>{chargeBlocked}</Typography>}
        <Button
          variant="contained"
          size="large"
          disabled={busy || Boolean(chargeBlocked)}
          onClick={() => setConfirming('charge')}
        >
          {`Charge ${money(totalCents)} to ${cardLabel}`}
        </Button>
      </Stack>
    );
  } else {
    actions = (
      <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
        <Typography>No card on file.</Typography>
        <Button
          variant="contained"
          size="large"
          disabled={busy}
          onClick={() => setConfirming('invoice')}
        >
          {`Send an invoice for ${money(totalCents)}`}
        </Button>
      </Stack>
    );
  }

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      <Typography variant="h6" component="h2">
        {`Next ${count} ${lessonWord}`}
      </Typography>
      <List dense aria-label="Next lessons">
        {items.map((item) => {
          const booked =
            item.lessonId && lessonActions ? lessonOf?.(item.lessonId) : undefined;
          return (
            <ListItem
              key={item.key}
              disableGutters
              sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}
            >
              <ListItemText
                sx={{ flex: '1 1 12rem', minWidth: 0 }}
                primary={formatWhen(item.scheduledAt)}
                secondary={
                  [
                    item.lessonId && 'Already on the calendar',
                    item.virtual && 'Online',
                  ]
                    .filter(Boolean)
                    .join(' · ') || undefined
                }
              />
              <Box sx={{ display: 'flex', gap: 0.5, flexShrink: 0 }}>
                {booked && lessonActions ? (
                  <LessonActionsMenu
                    lesson={booked}
                    context={{
                      // On this list only because it is not paid yet.
                      billed: false,
                      isHope,
                      hasCard: Boolean(cardLabel) && !chargeBlocked,
                      now,
                    }}
                    handlers={lessonActions}
                    when={formatWhen(item.scheduledAt)}
                    disabled={busy}
                  />
                ) : (
                  <Button
                    size="small"
                    disabled={busy}
                    aria-label={`Change ${formatWhen(item.scheduledAt)}`}
                    onClick={() => {
                      setMoving(item);
                      setMoveTo(item.scheduledAt);
                    }}
                  >
                    Change
                  </Button>
                )}
              </Box>
            </ListItem>
          );
        })}
      </List>
      {!isHope && hasRate && (
        <Typography sx={{ mb: 2 }}>{`Total ${money(totalCents)}`}</Typography>
      )}
      {/* Only dates not booked yet, and not while they are being booked, when
          the new lessons would look like an overlap with themselves. */}
      {overlapCheck && toBook > 0 && !busy && (
        <Box sx={{ mb: 2 }}>
          <TeacherOverlap
            {...overlapCheck}
            starts={proposed.map((i) => i.scheduledAt)}
            action="book"
          />
        </Box>
      )}
      {actions}

      <Dialog open={moving !== null} onClose={() => setMoving(null)}>
        <DialogTitle>Change this lesson</DialogTitle>
        <DialogContent>
          <Box sx={{ pt: 1 }}>
            <LocalizationProvider dateAdapter={AdapterDateFns}>
              <DateTimePicker
                label="Date & time"
                value={moveTo}
                onChange={(value) => setMoveTo(value)}
              />
            </LocalizationProvider>
          </Box>
          {onPushBack && (
            <Box sx={{ mt: 2 }}>
              <Typography variant="body2" color="textSecondary" sx={{ mb: 1 }}>
                Out that day? Move this lesson and every later one a week, so
                they keep their order.
              </Typography>
              <Button
                variant="outlined"
                onClick={() => {
                  if (moving) onPushBack(moving);
                  setMoving(null);
                }}
              >
                Push this and later lessons back a week
              </Button>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setMoving(null)}>Back</Button>
          <Button
            variant="contained"
            disabled={!moveTo || Number.isNaN(moveTo.getTime())}
            onClick={() => {
              if (moving && moveTo) onMove(moving, moveTo);
              setMoving(null);
            }}
          >
            Change
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={confirming !== null} onClose={() => setConfirming(null)}>
        <DialogTitle>
          {confirming === 'charge'
            ? `Charge ${money(totalCents)} to ${cardLabel}?`
            : `Send an invoice for ${money(totalCents)}?`}
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            {confirming === 'charge'
              ? `For the lessons on ${dateList(items)}.`
              : `Square emails the family an invoice for the lessons on ${dateList(items)}.`}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirming(null)}>Back</Button>
          <Button
            variant="contained"
            disabled={busy}
            onClick={() => {
              const action = confirming;
              setConfirming(null);
              if (action === 'charge') onCharge();
              if (action === 'invoice') onInvoice();
            }}
          >
            {confirming === 'charge' ? `Charge ${money(totalCents)}` : 'Send invoice'}
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
