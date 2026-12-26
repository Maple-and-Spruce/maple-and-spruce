'use client';

/**
 * Every lesson a student has had or has booked, newest first, each with what
 * paid for it (#84). It was two tables, so "was this lesson paid for?" meant
 * holding one in your head while reading the other.
 *
 * **One amount per payment.** A charge or invoice covering several lessons is
 * written out on the latest of them, and the others point at that one. A bill
 * for no lesson, such as strings, has a row of its own.
 *
 * A past lesson nobody paid for in the portal has an empty Billing cell and no
 * label (#158). Past payments were settled outside the portal, so it is not a
 * debt and must not read like one. Its menu can charge the card or send an
 * invoice, if somebody asks.
 *
 * The next step for a bill (send, mark paid, try again) is a button beside it.
 * Everything else is in the row's ⋮ menu: the lesson's own actions, the same as
 * on every tab, then the bill's.
 */
import { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  FormControlLabel,
  Skeleton,
  Stack,
  Switch,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import type {
  Instructor,
  Invoice,
  Lesson,
  LessonScheduledCharge,
  RequestState,
  StudentRecordRow,
} from '@maple/ts/domain';
import {
  SCHEDULE_TIME_ZONE,
  buildStudentRecordRows,
  lessonsAlreadyBilled,
  totalCents,
} from '@maple/ts/domain';
import {
  RowActionsMenu,
  formatCents,
  lessonActions,
  type LessonActionHandlers,
} from '@maple/react/lessons';
import {
  DATA_TABLE_PAGE_SIZE,
  DataTable,
  type DataTableColumn,
} from '@maple/react/ui/data-table';
import { BillingEntry, shortDate } from './BillingEntry';
import { StopChargeDialog, type StoppingCharge } from './StopChargeDialog';
import { billingMenuActions, type BillingHandlers } from './billing-actions';

export interface LessonBillingTableProps {
  lessonsState: RequestState<Lesson[]>;
  invoicesState: RequestState<Invoice[]>;
  chargesState: RequestState<LessonScheduledCharge[]>;
  /** Hope lessons bill through EMA, so nothing here charges them. */
  isHope: boolean;
  /** A card is linked and can be charged, so "Charge the card" is offered. */
  hasCard: boolean;
  /** Names the teacher column; without it the column is left out. */
  instructors?: Instructor[];
  /** The lesson a link pointed at, shown highlighted. */
  highlightLessonId?: string | null;
  /** Something is being saved: every action waits for it. */
  busy: boolean;
  /** Why the last thing tried from here did not work. */
  error?: string | null;
  now?: Date;
  /** The lesson's part of the row menu, the same one every tab shows. */
  actions: LessonActionHandlers;
  /** Leave out to show billing without offering to change it. */
  billing?: BillingHandlers;
  /**
   * The lesson that replaced a cancelled one, if any (#209). A replaced lesson
   * cannot be restored or credited again, and its row says where it went.
   */
  replacementOf?: (lesson: Lesson) => Lesson | undefined;
  onAdd?: () => void;
  onNewInvoice?: () => void;
}

function format(at: Date, options: Intl.DateTimeFormatOptions): string {
  return at.toLocaleString('en-US', { timeZone: SCHEDULE_TIME_ZONE, ...options });
}

const formatDate = (at: Date) =>
  format(at, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const formatTime = (at: Date) =>
  format(at, { hour: 'numeric', minute: '2-digit' });

/** "Cancelled · Weather · Rescheduled to Sep 22": what became of the lesson. */
function lessonNote(
  lesson: Lesson,
  replacement: Lesson | undefined,
  lessonsById: Map<string, Lesson>
): string {
  const notes: string[] = [];
  if (lesson.status === 'cancelled') notes.push('Cancelled');
  else if (lesson.virtual) notes.push('Online');
  if (lesson.cancelledFor === 'weather') notes.push('Weather');
  if (replacement) {
    notes.push(`Rescheduled to ${shortDate(replacement.scheduledAt)}`);
  } else if (lesson.creditForLessonId) {
    const original = lessonsById.get(lesson.creditForLessonId);
    notes.push(original ? `Credit for ${shortDate(original.scheduledAt)}` : 'Credit');
  }
  return notes.join(' · ');
}

const isWaiting = (state: RequestState<unknown>) =>
  state.status === 'idle' || state.status === 'loading';

export function LessonBillingTable(props: LessonBillingTableProps) {
  const { lessonsState, invoicesState, chargesState } = props;

  // All three at once: a lesson shown before its billing would look unpaid,
  // and its menu would offer to charge for it.
  if ([lessonsState, invoicesState, chargesState].some(isWaiting)) {
    return (
      <Box aria-busy="true" aria-label="Loading lessons and billing">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} variant="text" height={36} />
        ))}
      </Box>
    );
  }
  if (lessonsState.status === 'error') {
    return (
      <Alert severity="error">Could not load lessons: {lessonsState.error}</Alert>
    );
  }
  // Mounted only once the lessons are known, so the table opens on the page
  // holding a linked lesson.
  return lessonsState.status === 'success' ? (
    <Table {...props} lessons={lessonsState.data} />
  ) : null;
}

const NONE: never[] = [];

function Table({
  lessons,
  invoicesState,
  chargesState,
  isHope,
  hasCard,
  instructors,
  highlightLessonId,
  busy,
  error,
  now = new Date(),
  actions,
  billing,
  replacementOf,
  onAdd,
  onNewInvoice,
}: LessonBillingTableProps & { lessons: Lesson[] }) {
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [stopping, setStopping] = useState<StoppingCharge | null>(null);
  const nowMs = now.getTime();

  const invoices = invoicesState.status === 'success' ? invoicesState.data : NONE;
  const charges = chargesState.status === 'success' ? chargesState.data : NONE;
  const loadErrors = [
    invoicesState.status === 'error' && `invoices: ${invoicesState.error}`,
    chargesState.status === 'error' && `card charges: ${chargesState.error}`,
  ].filter((message): message is string => Boolean(message));
  const billingKnown = loadErrors.length === 0;

  const lessonsById = useMemo(
    () => new Map(lessons.map((l) => [l.id, l])),
    [lessons]
  );
  const billed = useMemo(
    () => new Set(lessonsAlreadyBilled(lessons.map((l) => l.id), charges, invoices)),
    [lessons, charges, invoices]
  );
  const allRows = useMemo(
    () => buildStudentRecordRows(lessons, invoices, charges),
    [lessons, invoices, charges]
  );
  const openRows = useMemo(
    () => allRows.filter((r) => r.billing.some((b) => !b.record.isSettled)),
    [allRows]
  );
  const openCount = new Set(
    openRows.flatMap((r) =>
      r.billing.filter((b) => !b.record.isSettled).map((b) => b.record.id)
    )
  ).size;
  const rows = onlyOpen ? openRows : allRows;
  const failed = charges.filter((c) => c.status === 'failed');
  // A Hope student has billing only from before they were one.
  const showBilling =
    !isHope || !billingKnown || allRows.some((r) => r.billing.length > 0);

  const columns = useMemo<DataTableColumn<StudentRecordRow>[]>(() => {
    const names = new Map((instructors ?? []).map((i) => [i.id, i.name]));

    const menuFor = ({ lesson, date, billing: entries }: StudentRecordRow) => (
      <RowActionsMenu
        when={
          lesson ? `${formatDate(date)}, ${formatTime(date)}` : `bill on ${formatDate(date)}`
        }
        disabled={busy}
        groups={[
          lesson
            ? lessonActions(
                lesson,
                {
                  // Not known is treated as billed: never offer to ask twice.
                  billed: !billingKnown || billed.has(lesson.id),
                  isHope,
                  hasCard,
                  replaced: Boolean(replacementOf?.(lesson)),
                  now: new Date(nowMs),
                },
                actions
              )
            : [],
          ...entries.map(({ record }) =>
            billing
              ? billingMenuActions(record, billing, (what, charge) =>
                  setStopping({ what, charge })
                )
              : []
          ),
        ]}
      />
    );

    return [
      {
        id: 'date',
        accessorFn: (row) => row.date.getTime(),
        header: 'Date',
        size: 165,
        cell: ({ row: { original: row } }) => {
          const { lesson, date } = row;
          const note =
            lesson && lessonNote(lesson, replacementOf?.(lesson), lessonsById);
          return (
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 500 }}>
                {formatDate(date)}
              </Typography>
              <Typography variant="caption" color="textSecondary" component="div">
                {lesson
                  ? `${formatTime(date)} · ${lesson.durationMinutes} min`
                  : 'No lesson'}
              </Typography>
              {note && (
                <Typography variant="caption" component="div">
                  {note}
                </Typography>
              )}
            </Box>
          );
        },
      },
      ...(showBilling
        ? [
            {
              id: 'billing',
              header: 'Billing',
              // Narrow enough that the button wraps into view on a phone.
              size: 230,
              enableSorting: false,
              cell: ({ row: { original: row } }) => (
                <Stack spacing={1}>
                  {row.billing.map((entry) => (
                    <BillingEntry
                      key={`${entry.record.kind}:${entry.record.id}`}
                      entry={entry}
                      lesson={row.lesson}
                      lessonsById={lessonsById}
                      handlers={billing}
                      disabled={busy}
                    />
                  ))}
                  {!billingKnown && row.billing.length === 0 && (
                    <Typography variant="body2" color="textSecondary">
                      Not known
                    </Typography>
                  )}
                </Stack>
              ),
            } satisfies DataTableColumn<StudentRecordRow>,
          ]
        : []),
      ...(instructors
        ? [
            {
              id: 'teacher',
              accessorFn: (row) =>
                (row.lesson && names.get(row.lesson.teacherId)) ?? '',
              header: 'Teacher',
              size: 130,
            } satisfies DataTableColumn<StudentRecordRow>,
          ]
        : []),
      {
        id: 'actions',
        header: 'Actions',
        size: 60,
        enableSorting: false,
        meta: { align: 'right', hideHeader: true },
        cell: ({ row }) => menuFor(row.original),
      },
    ];
  }, [
    instructors,
    busy,
    isHope,
    hasCard,
    actions,
    billing,
    billed,
    billingKnown,
    showBilling,
    lessonsById,
    replacementOf,
    nowMs,
  ]);

  const highlightIndex = highlightLessonId
    ? rows.findIndex((r) => r.id === highlightLessonId)
    : -1;

  return (
    <>
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      {!billingKnown && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {`Could not load ${loadErrors.join('; ')}. What is paid may be missing below, so nothing can be charged from here.`}
        </Alert>
      )}
      {failed.length > 0 && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {`${failed.length} charge${failed.length === 1 ? '' : 's'} failed, totalling ${formatCents(totalCents(failed))}. Nothing retries on its own, so these need chasing by hand.`}
        </Alert>
      )}
      <Box aria-label="Lesson activity" role="region">
        <DataTable
          label={showBilling ? 'Lessons and billing' : 'Lessons'}
          rowsState={{ status: 'success', data: rows }}
          columns={columns}
          getRowId={(row) => row.id}
          initialSort={{ id: 'date', desc: true }}
          pinned={{ start: ['date'], end: ['actions'] }}
          initialPageIndex={
            highlightIndex >= 0 ? Math.floor(highlightIndex / DATA_TABLE_PAGE_SIZE) : 0
          }
          highlightedRowId={highlightLessonId}
          emptyMessage={
            onlyOpen ? 'No open billing. Everything is paid or closed.' : 'No lessons yet.'
          }
          dense
          toolbar={
            <Stack
              direction="row"
              sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1, ml: 0.5 }}
            >
              {onAdd && (
                <Button
                  variant="contained"
                  size="small"
                  startIcon={<AddIcon />}
                  onClick={onAdd}
                >
                  Add a lesson
                </Button>
              )}
              {onNewInvoice && billingKnown && (
                <Button
                  variant="outlined"
                  size="small"
                  startIcon={<AddIcon />}
                  onClick={onNewInvoice}
                >
                  New invoice
                </Button>
              )}
              {showBilling && (
                <FormControlLabel
                  control={
                    <Switch
                      checked={onlyOpen}
                      onChange={(e) => setOnlyOpen(e.target.checked)}
                    />
                  }
                  label={`Only open billing (${openCount})`}
                />
              )}
            </Stack>
          }
        />
      </Box>
      {stopping && billing && (
        <StopChargeDialog
          stopping={stopping}
          onClose={() => setStopping(null)}
          onCancelCharge={billing.onCancelCharge}
          onWaiveCharge={billing.onWaiveCharge}
        />
      )}
    </>
  );
}
