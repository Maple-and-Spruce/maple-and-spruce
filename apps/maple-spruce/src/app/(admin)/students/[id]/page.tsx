'use client';

/**
 * A student, in three tabs (#158).
 *
 *  - **Next lessons** (the default): what Katie does in the five minutes at
 *    the end of a lesson — book the next four and take payment, one button.
 *  - **Settings**: the weekly time, the next few lessons to move or delete,
 *    and the card on file.
 *  - **Activity**: the record of lessons and billing, rarely opened. The only
 *    place a past lesson can be charged for, and it never calls an unpaid
 *    past lesson out as a problem: past payments were settled outside the
 *    portal. Any lesson can be added, marked cancelled (kept on the record)
 *    or deleted from here.
 *
 * Nothing here marks lessons taught or missed. A lesson is scheduled or
 * deleted, paid or not (#157).
 */
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  Alert,
  Box,
  Breadcrumbs,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Skeleton,
  Tab,
  Tabs,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import {
  chargeToSettle,
  CHARGE_LESSON_PARAM,
  instrumentLabel,
  SCHEDULE_TIME_ZONE,
  invoicedLessonIds,
  isAutoChargeEligible,
  lessonBillingState,
  planPushLessonsBack,
  resolvePrivatePayLessonRateCents,
  errorMessageFor,
} from '@maple/ts/domain';
import type {
  CreateInvoiceInput,
  CreateStudentInput,
  Invoice,
  Lesson,
  LessonScheduledCharge,
  ManualInvoicePaymentSource,
  RequestState,
  StudentLessonSchedule,
  UpdateInvoiceInput,
  UpdateLessonInput,
} from '@maple/ts/domain';
import { DeleteConfirmDialog } from '@maple/react/ui';
import {
  CancelLessonDialog,
  EditLessonDialog,
  HopeScholarshipBanner,
  HopeStudentBilling,
  LessonActivity,
  FailedChargePanel,
  NextLessonsPanel,
  PaymentMethodCard,
  PushLessonsBackDialog,
  type LessonActionHandlers,
  ScheduleLessonDialog,
  type ScheduleSingleInput,
  type ScheduleSeriesInput,
  StandingScheduleCard,
  StandingScheduleDialog,
  UpcomingLessonsCard,
  buildNextLessons,
  describeCard,
  describeSchedule,
  isLessonPaid,
  paidThrough,
  type LessonActivityLabel,
  type NextLessonItem,
  type NextLessonsView,
} from '@maple/react/lessons';
import { BillingTable, InvoiceBuilderDialog } from '@maple/react/invoices';
import { StudentForm } from '@maple/react/students';
import {
  useHopeProducts,
  useInstruments,
  useHopeQueue,
  useInstructors,
  useInvoices,
  useLessonBilling,
  useLessonBlocks,
  useLessons,
  useSquareCardCandidates,
  useStudentLessonSchedules,
  useStudents,
} from '../../../../hooks';
import {
  blockInvoiceInput,
  defaultDurationFor,
  planFillBlock,
  type StandingScheduleSubmit,
} from '../student-billing';
import { bookAndPay, formatDateList, type PayMethod } from './book-and-pay';

export const STUDENT_TABS = ['next', 'settings', 'activity'] as const;
export type StudentTab = (typeof STUDENT_TABS)[number];

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/** "Mon, Oct 5" in the studio's timezone, so it matches the lesson lists. */
function formatDay(date: Date): string {
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: SCHEDULE_TIME_ZONE,
  });
}

export default function StudentDetailPage() {
  const params = useParams<{ id: string }>();
  const studentId = params?.id ?? '';
  const router = useRouter();
  const searchParams = useSearchParams();
  // A needs-attention row links to a past lesson (#128): it lives on Activity.
  const chargeLessonId = searchParams?.get(CHARGE_LESSON_PARAM) ?? null;
  const tabParam = searchParams?.get('tab');
  const tab: StudentTab = STUDENT_TABS.includes(tabParam as StudentTab)
    ? (tabParam as StudentTab)
    : chargeLessonId
      ? 'activity'
      : 'next';
  const setTab = (next: StudentTab) =>
    router.replace(`/students/${studentId}?tab=${next}`, { scroll: false });

  const { studentsState, fetchStudents, updateStudent } = useStudents({
    confirmed: true, // invoices are priced from this student's rate
  });
  const { instructorsState } = useInstructors();
  const {
    cardsState,
    isSaving: isCardSaving,
    linkError,
    setStudentCard,
  } = useSquareCardCandidates();
  const {
    billingState,
    pendingId: chargePendingId,
    actionError: chargeError,
    stopCharge,
    chargeNow,
    refetch: refetchBilling,
  } = useLessonBilling(studentId);
  const {
    lessonsState,
    fetchLessons,
    createLesson,
    createLessonSeries,
    updateLesson,
    deleteLesson,
    rescheduleLessonWithCredit,
    pushLessonsBack,
  } = useLessons({ studentId });
  const {
    invoicesState,
    fetchInvoices,
    createInvoice,
    updateInvoice,
    recordPayment,
    deleteInvoice,
  } = useInvoices({ studentId });
  const { lessonBlocksState } = useLessonBlocks();
  const { productsState: hopeProductsState } = useHopeProducts();
  const { instrumentsState } = useInstruments();
  const instruments =
    instrumentsState.status === 'success' ? instrumentsState.data : undefined;
  const {
    schedulesState,
    createSchedule,
    updateSchedule,
    pendingId: schedulePendingId,
  } = useStudentLessonSchedules(studentId);

  const student = useMemo(() => {
    if (studentsState.status !== 'success') return undefined;
    return studentsState.data.find((s) => s.id === studentId);
  }, [studentsState, studentId]);
  const isHope = Boolean(student?.isHopeScholarship);
  const {
    queueState: hopeQueueState,
    recordSubmissions: recordHopeSubmissions,
    recording: hopeRecording,
    saveOrder: saveHopeOrder,
    isSavingOrder: isSavingHopeOrder,
  } = useHopeQueue({ studentId, enabled: isHope });

  const instructors =
    instructorsState.status === 'success' ? instructorsState.data : [];
  const blocks =
    lessonBlocksState.status === 'success' ? lessonBlocksState.data : [];
  const hopeProducts =
    hopeProductsState.status === 'success' ? hopeProductsState.data : [];
  const lessons = useMemo(
    () => (lessonsState.status === 'success' ? lessonsState.data : []),
    [lessonsState]
  );
  const charges = useMemo(
    () => (billingState.status === 'success' ? billingState.data.charges : []),
    [billingState]
  );
  const invoices = useMemo(
    () => (invoicesState.status === 'success' ? invoicesState.data : []),
    [invoicesState]
  );
  const rateByLength =
    billingState.status === 'success' ? billingState.data.rateByLength : {};
  const activeSchedule = useMemo(
    () =>
      schedulesState.status === 'success'
        ? schedulesState.data.find((s) => s.status === 'active')
        : undefined,
    [schedulesState]
  );

  // ---- Next lessons -------------------------------------------------------

  const [moved, setMoved] = useState<ReadonlyMap<string, Date>>(new Map());
  /**
   * Proposed dates Katie pushed back: not booked yet, so pushing one back is
   * skipping it, and the plan fills the four from the following weeks.
   */
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [payNotice, setPayNotice] = useState<string | null>(null);

  const nextState = useMemo<RequestState<NextLessonsView>>(() => {
    const sources = [lessonsState, billingState, invoicesState, schedulesState];
    const failed = sources.find((s) => s.status === 'error');
    if (failed && failed.status === 'error') {
      return { status: 'error', error: failed.error };
    }
    if (sources.some((s) => s.status !== 'success')) return { status: 'loading' };
    return {
      status: 'success',
      data: buildNextLessons({
        schedule: activeSchedule,
        lessons,
        charges,
        invoicedIds: invoicedLessonIds(invoices),
        now: new Date(),
        moved,
        skipped,
      }),
    };
  }, [
    lessonsState,
    billingState,
    invoicesState,
    schedulesState,
    activeSchedule,
    lessons,
    charges,
    invoices,
    moved,
    skipped,
  ]);

  const priceOf = (item: Pick<Lesson, 'durationMinutes'>) =>
    student ? resolvePrivatePayLessonRateCents(item, student, rateByLength) : 0;

  const cardLabel = student?.squareCardId
    ? describeCard(student.cardBrand, student.cardLast4)
    : undefined;

  /** The server refuses a card charge for an inactive student; say so first. */
  const chargeBlocked =
    student && !isHope && !isAutoChargeEligible(student)
      ? 'This student is inactive, so the card cannot be charged. Set them to active in Settings first.'
      : undefined;

  const handleMoveNext = async (item: NextLessonItem, to: Date) => {
    if (item.lessonId) {
      // Already on the calendar: move the lesson itself.
      setPaying(true);
      setPayError(null);
      try {
        await updateLesson({ id: item.lessonId, scheduledAt: to });
      } catch (err) {
        setPayError(errorMessageFor(err, 'Could not move it'));
      } finally {
        setPaying(false);
      }
      return;
    }
    setMoved((prev) => new Map(prev).set(item.key, to));
  };

  const handlePay = async (method: PayMethod) => {
    if (!student || nextState.status !== 'success') return;
    setPaying(true);
    setPayError(null);
    try {
      const result = await bookAndPay(
        {
          createLessonSeries,
          chargeNow: (input) => chargeNow(input),
          createInvoice,
        },
        {
          student,
          schedule: activeSchedule,
          items: nextState.data.items,
          blocks,
          instructors,
          rateByLength,
          method,
        }
      );
      // Whatever happened, the lessons and billing on screen must match it.
      await Promise.all([fetchLessons(), fetchInvoices()]);
      if (result.ok) {
        setPayNotice(result.notice);
        setMoved(new Map());
        setSkipped(new Set());
      } else {
        setPayError(result.error);
      }
    } finally {
      setPaying(false);
    }
  };

  // ---- A charge that did not go through -----------------------------------

  /** Settled before the next lessons are offered: it still holds its own. */
  const unsettled = useMemo(
    () => (isHope ? undefined : chargeToSettle(charges, new Date())),
    [charges, isHope]
  );
  const unsettledLessons = useMemo(
    () =>
      lessons
        .filter((l) => l.status !== 'cancelled' && unsettled?.lessonIds.includes(l.id))
        .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime()),
    [lessons, unsettled]
  );
  const unsettledDates = unsettledLessons.map((l) => l.scheduledAt);

  // After a payment its notice comes first, whatever else is waiting.
  const showUnsettled =
    unsettled !== undefined && !payNotice && nextState.status === 'success';

  /** Runs one way of settling it, holding every button until it is done. */
  const settleCharge = async (run: () => Promise<string | null>) => {
    setPaying(true);
    setPayError(null);
    try {
      setPayError(await run());
    } finally {
      setPaying(false);
    }
  };

  const handleRetryCharge = (charge: LessonScheduledCharge) =>
    settleCharge(async () => {
      const failure = await chargeNow({ studentId, retryChargeId: charge.id });
      if (failure) return failure;
      setPayNotice(
        `Charged ${money(charge.amountCents)} for ${formatDateList(unsettledDates)}.`
      );
      return null;
    });

  const handleInvoiceInstead = (charge: LessonScheduledCharge) =>
    settleCharge(async () => {
      if (!student) return null;
      const amountCents = unsettledLessons.reduce((sum, l) => sum + priceOf(l), 0);
      // The charge goes first. While it stands, the server refuses the invoice.
      const notStopped = await stopCharge(charge.id, 'cancelled');
      if (notStopped) return notStopped;
      try {
        await createInvoice(
          blockInvoiceInput(student, { lessons: unsettledLessons, amountCents }, rateByLength)
        );
      } catch (err) {
        return `The card charge was cancelled, but the invoice was not sent: ${errorMessageFor(
          err,
          'unknown error'
        )} Send it with New invoice on the Activity tab.`;
      }
      setPayNotice(
        `Sent an invoice for ${money(amountCents)} for ${formatDateList(unsettledDates)}.`
      );
      return null;
    });

  // ---- Settings -----------------------------------------------------------

  const [editStudentOpen, setEditStudentOpen] = useState(false);
  const [isSavingStudent, setIsSavingStudent] = useState(false);
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<
    StudentLessonSchedule | undefined
  >();
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [addLessonOpen, setAddLessonOpen] = useState(false);
  const [editLesson, setEditLesson] = useState<Lesson | undefined>();
  const [deletingLesson, setDeletingLesson] = useState<Lesson | null>(null);
  const [pendingLessonId, setPendingLessonId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const upcomingState = useMemo<RequestState<Lesson[]>>(() => {
    if (lessonsState.status !== 'success') return lessonsState;
    const now = Date.now();
    return {
      status: 'success',
      data: lessonsState.data
        .filter((l) => l.status !== 'cancelled' && l.scheduledAt.getTime() >= now)
        .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime()),
    };
  }, [lessonsState]);

  const paidLessonIds = useMemo(
    () =>
      new Set(
        lessons
          .filter((l) => isLessonPaid(l.id, charges, invoices))
          .map((l) => l.id)
      ),
    [lessons, charges, invoices]
  );

  // ---- Push lessons back a week ------------------------------------------

  /** The first lesson Katie is pushing back; every later one moves with it. */
  const [pushAnchor, setPushAnchor] = useState<Lesson | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);

  const pushMoves = useMemo(
    () =>
      pushAnchor
        ? planPushLessonsBack(pushAnchor, lessons)
            .reverse()
            .map(({ lesson, to }) => ({
              id: lesson.id,
              from: lesson.scheduledAt,
              to,
              paid: paidLessonIds.has(lesson.id),
            }))
        : [],
    [pushAnchor, lessons, paidLessonIds]
  );

  const openPushBack = (lesson: Lesson) => {
    setPushError(null);
    setPushAnchor(lesson);
  };

  const handlePushBackNext = (item: NextLessonItem) => {
    const booked = item.lessonId
      ? lessons.find((l) => l.id === item.lessonId)
      : undefined;
    if (booked) {
      openPushBack(booked);
      return;
    }
    setSkipped((prev) => new Set(prev).add(item.key));
  };

  const confirmPushBack = async () => {
    if (!pushAnchor) return;
    setPushBusy(true);
    setPushError(null);
    try {
      await pushLessonsBack(pushAnchor.id);
      setPushAnchor(null);
    } catch (err) {
      setPushError(errorMessageFor(err, 'Could not push them back'));
    } finally {
      setPushBusy(false);
    }
  };

  const openScheduleDialog = (schedule?: StudentLessonSchedule) => {
    setEditingSchedule(schedule);
    setScheduleError(null);
    setScheduleDialogOpen(true);
  };

  const handleScheduleSubmit = async (input: StandingScheduleSubmit) => {
    setScheduleError(null);
    try {
      if (editingSchedule) {
        await updateSchedule({ id: editingSchedule.id, ...input });
      } else {
        await createSchedule({ ...input, studentId });
      }
      setScheduleDialogOpen(false);
      setEditingSchedule(undefined);
    } catch (err) {
      setScheduleError(
        errorMessageFor(err, 'Could not save the weekly time')
      );
    }
  };

  const handleEndSchedule = async (schedule: StudentLessonSchedule) => {
    await updateSchedule({ id: schedule.id, status: 'ended', endsOn: new Date() });
  };

  const handleDeleteLesson = async () => {
    if (!deletingLesson) return;
    setPendingLessonId(deletingLesson.id);
    setIsSubmitting(true);
    try {
      await deleteLesson(deletingLesson.id);
      setDeletingLesson(null);
    } finally {
      setIsSubmitting(false);
      setPendingLessonId(null);
    }
  };

  // ---- Cancel, or cancel and reschedule with a credit (#209) -------------

  const [cancellingLesson, setCancellingLesson] = useState<Lesson | null>(null);
  /** The weather dialog (#210) is the same dialog, offering reschedule or online. */
  const [cancelVariant, setCancelVariant] = useState<'cancel' | 'weather'>(
    'cancel'
  );
  const [cancelError, setCancelError] = useState<string | null>(null);

  /** Each cancelled lesson's replacement, by the cancelled lesson's id. */
  const replacements = useMemo(() => {
    const byOriginal = new Map<string, Lesson>();
    for (const lesson of lessons) {
      if (lesson.creditForLessonId) byOriginal.set(lesson.creditForLessonId, lesson);
    }
    return byOriginal;
  }, [lessons]);

  const openCancel = (lesson: Lesson) => {
    setCancelError(null);
    setCancelVariant('cancel');
    setCancellingLesson(lesson);
  };

  const openWeather = (lesson: Lesson) => {
    setCancelError(null);
    setCancelVariant('weather');
    setCancellingLesson(lesson);
  };

  /** Online keeps the time and payment and frees the room; back again needs it free. */
  const setVirtual = async (lesson: Lesson, virtual: boolean) => {
    setPendingLessonId(lesson.id);
    setCancelError(null);
    setActivityError(null);
    try {
      await updateLesson({ id: lesson.id, virtual });
      setCancellingLesson(null);
    } catch (err) {
      const message =
        errorMessageFor(err, 'Could not update the lesson');
      if (virtual) setCancelError(message);
      else setActivityError(message);
    } finally {
      setPendingLessonId(null);
    }
  };

  const handleCancelOnly = async (lesson: Lesson) => {
    setPendingLessonId(lesson.id);
    setCancelError(null);
    try {
      await updateLesson({ id: lesson.id, status: 'cancelled' });
      setCancellingLesson(null);
      // The server takes the lesson off any charge not yet taken, or cancels it.
      await refetchBilling();
    } catch (err) {
      setCancelError(errorMessageFor(err, 'Could not cancel the lesson'));
    } finally {
      setPendingLessonId(null);
    }
  };

  const handleReschedule = async (lesson: Lesson, scheduledAt: Date) => {
    const plan = planFillBlock(blocks, instructors, lesson, [scheduledAt]);
    if (plan.blocked) {
      setCancelError(plan.blocked);
      return;
    }
    setPendingLessonId(lesson.id);
    setCancelError(null);
    try {
      await rescheduleLessonWithCredit({
        lessonId: lesson.id,
        scheduledAt,
        blockStrategy: plan.blockStrategy,
        ...(cancelVariant === 'weather' ? { reason: 'weather' as const } : {}),
      });
      setCancellingLesson(null);
      // The payment moved to the new lesson, so the charges and invoices the
      // page holds no longer say who they cover.
      await Promise.all([refetchBilling(), fetchInvoices()]);
    } catch (err) {
      setCancelError(
        errorMessageFor(err, 'Could not reschedule the lesson')
      );
    } finally {
      setPendingLessonId(null);
    }
  };

  const handleEditSubmit = async (input: UpdateLessonInput) => {
    setIsSubmitting(true);
    try {
      await updateLesson(input);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveStudent = async (data: CreateStudentInput) => {
    setIsSavingStudent(true);
    try {
      await updateStudent({ id: studentId, ...data });
      setEditStudentOpen(false);
    } finally {
      setIsSavingStudent(false);
    }
  };

  // ---- Activity -----------------------------------------------------------

  const [settling, setSettling] = useState<{
    lesson: Lesson;
    method: 'card' | 'invoice';
  } | null>(null);
  const [settleError, setSettleError] = useState<string | null>(null);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [invoiceDialogOpen, setInvoiceDialogOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | undefined>();
  const [invoiceToDelete, setInvoiceToDelete] = useState<Invoice | null>(null);
  const [invoiceToVoid, setInvoiceToVoid] = useState<Invoice | null>(null);

  const chargesState = useMemo<RequestState<LessonScheduledCharge[]>>(
    () =>
      billingState.status === 'success'
        ? { status: 'success', data: billingState.data.charges }
        : billingState,
    [billingState]
  );

  const activityLabel = (lesson: Lesson): LessonActivityLabel => {
    if (lesson.status === 'cancelled') return 'cancelled';
    const state = lessonBillingState(lesson.id, charges, invoices);
    if (isLessonPaid(lesson.id, charges, invoices)) return 'paid';
    if (state.kind === 'invoiced' && state.status !== 'void') return 'invoiced';
    return 'none';
  };

  const handleSettle = async () => {
    if (!settling || !student) return;
    const { lesson, method } = settling;
    const amountCents = priceOf(lesson);
    setIsSubmitting(true);
    setSettleError(null);
    try {
      if (method === 'card') {
        const failure = await chargeNow({
          studentId,
          lessonIds: [lesson.id],
          amountCents,
        });
        if (failure) {
          // The failed charge is now under Billing, with its own Try again.
          // Pressing Charge here again would only be refused.
          setActivityError('The charge did not go through. See Billing below.');
          setSettling(null);
          return;
        }
      } else {
        await createInvoice(
          blockInvoiceInput(student, { lessons: [lesson], amountCents }, rateByLength)
        );
        await fetchInvoices();
      }
      setSettling(null);
    } catch (err) {
      setSettleError(errorMessageFor(err, 'Could not do that'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const setLessonStatus = async (
    lesson: Lesson,
    status: 'cancelled' | 'scheduled'
  ) => {
    setPendingLessonId(lesson.id);
    setActivityError(null);
    try {
      await updateLesson({ id: lesson.id, status });
    } catch (err) {
      setActivityError(
        errorMessageFor(err, 'Could not update the lesson')
      );
    } finally {
      setPendingLessonId(null);
    }
  };

  const runInvoiceAction = async (action: () => Promise<unknown>) => {
    setIsSubmitting(true);
    try {
      await action();
    } finally {
      setIsSubmitting(false);
    }
  };

  /** The same from the billing table, where a failure shows above the lists. */
  const runInvoiceRowAction = async (
    fallback: string,
    action: () => Promise<unknown>
  ) => {
    setActivityError(null);
    try {
      await runInvoiceAction(action);
    } catch (err) {
      setActivityError(errorMessageFor(err, fallback));
    }
  };

  // ---- Render -------------------------------------------------------------

  /** One menu for a lesson, whichever tab shows it. */
  const lessonActionHandlers: LessonActionHandlers = {
    onMove: (lesson) => setEditLesson(lesson),
    onPushBack: openPushBack,
    onCharge: (lesson) => {
      setSettleError(null);
      setSettling({ lesson, method: 'card' });
    },
    onInvoice: (lesson) => {
      setSettleError(null);
      setSettling({ lesson, method: 'invoice' });
    },
    onCancel: openCancel,
    onRestore: (lesson) => setLessonStatus(lesson, 'scheduled'),
    onReschedule: openCancel,
    onWeather: openWeather,
    onInPerson: (lesson) => setVirtual(lesson, false),
    onDelete: (lesson) => setDeletingLesson(lesson),
  };

  if (studentsState.status === 'idle' || studentsState.status === 'loading') {
    return (
      <Box aria-busy="true">
        <Skeleton variant="text" width={240} height={40} sx={{ mb: 1 }} />
        <Skeleton variant="text" width={320} sx={{ mb: 3 }} />
        <Skeleton variant="rectangular" height={240} />
      </Box>
    );
  }
  if (studentsState.status === 'error') {
    return (
      <Alert severity="error">
        Could not load the student: {studentsState.error}
      </Alert>
    );
  }
  if (!student) {
    return (
      <>
        <Alert severity="error">Student not found.</Alert>
        <Button component={Link} href="/students" sx={{ mt: 2 }}>
          Back to students
        </Button>
      </>
    );
  }

  // The one line that orients: what they play, when, and how far they are paid.
  const paidUntil = paidThrough(lessons, charges, invoices, new Date());
  const orientation = [
    instrumentLabel(student.instrument, instruments),
    activeSchedule ? describeSchedule(activeSchedule) : 'No weekly time',
    isHope
      ? 'Hope Scholarship'
      : paidUntil
        ? `Paid through ${formatDay(paidUntil)}`
        : null,
  ]
    .filter(Boolean)
    .join(' · ');

  let voidMessage: string | undefined;
  if (invoiceToVoid) {
    const lines = invoiceToVoid.lineItems.length;
    voidMessage = `Void the invoice for ${lines} line${
      lines === 1 ? '' : 's'
    }? It stays on the record, marked cancelled.`;
  }

  return (
    <>
      <Breadcrumbs sx={{ mb: 1 }}>
        <Link href="/students" style={{ color: 'inherit' }}>
          Students
        </Link>
        <Typography color="textPrimary">{student.name}</Typography>
      </Breadcrumbs>
      <Typography variant="h4" component="h1">
        {student.name}
      </Typography>
      <Typography color="textSecondary" sx={{ mb: 2 }}>
        {orientation}
      </Typography>

      <Tabs
        value={tab}
        onChange={(_, next: StudentTab) => setTab(next)}
        sx={{ mb: 3, borderBottom: 1, borderColor: 'divider' }}
      >
        <Tab value="next" label="Next lessons" />
        <Tab value="settings" label="Settings" />
        <Tab value="activity" label="Activity" />
      </Tabs>

      {tab === 'next' && showUnsettled && unsettled && (
        <FailedChargePanel
          charge={unsettled}
          lessonDates={unsettledDates}
          cardLabel={cardLabel}
          chargeBlocked={chargeBlocked}
          invoiceCents={unsettledLessons.reduce((sum, l) => sum + priceOf(l), 0)}
          busy={paying}
          error={payError}
          onTryAgain={() => handleRetryCharge(unsettled)}
          onInvoiceInstead={() => handleInvoiceInstead(unsettled)}
          onCheckAgain={() =>
            settleCharge(async () => {
              await refetchBilling();
              return null;
            })
          }
          onChangeCard={() => setTab('settings')}
        />
      )}
      {tab === 'next' && !showUnsettled && (
        <NextLessonsPanel
          viewState={nextState}
          priceOf={priceOf}
          isHope={isHope}
          cardLabel={cardLabel}
          chargeBlocked={chargeBlocked}
          busy={paying}
          error={payError}
          notice={payNotice}
          onMove={handleMoveNext}
          onPushBack={handlePushBackNext}
          lessonOf={(id) => lessons.find((l) => l.id === id)}
          lessonActions={lessonActionHandlers}
          onCharge={() => handlePay('card')}
          onInvoice={() => handlePay('invoice')}
          onBook={() => handlePay('none')}
          onSetWeeklyTime={() => {
            setTab('settings');
            openScheduleDialog();
          }}
          onBookMore={() => setPayNotice(null)}
        />
      )}

      {tab === 'settings' && (
        <>
          {isHope && (
            <HopeScholarshipBanner
              hopeProductId={student.hopeProductId}
              products={hopeProducts}
              onChooseProduct={() => setEditStudentOpen(true)}
            />
          )}
          <StandingScheduleCard
            schedulesState={schedulesState}
            instructors={instructors}
            pendingId={schedulePendingId}
            onAdd={() => openScheduleDialog()}
            onEdit={(schedule) => openScheduleDialog(schedule)}
            onEnd={handleEndSchedule}
          />
          {activityError && (
            <Alert
              severity="error"
              sx={{ mb: 2 }}
              onClose={() => setActivityError(null)}
            >
              {activityError}
            </Alert>
          )}
          <UpcomingLessonsCard
            lessonsState={upcomingState}
            paidLessonIds={paidLessonIds}
            pendingLessonId={pendingLessonId}
            actions={lessonActionHandlers}
          />
          <Box sx={{ display: 'flex', gap: 1, mb: 3, flexWrap: 'wrap' }}>
            <Button
              startIcon={<AddIcon />}
              onClick={() => setAddLessonOpen(true)}
              disabled={instructors.length === 0}
            >
              Add a lesson
            </Button>
            <Button
              startIcon={<EditIcon />}
              onClick={() => setEditStudentOpen(true)}
              disabled={instructors.length === 0}
            >
              Edit student details
            </Button>
          </Box>
          {!isHope && (
            <PaymentMethodCard
              student={student}
              cards={cardsState.status === 'success' ? cardsState.data.cards : []}
              linkedTo={
                cardsState.status === 'success' ? cardsState.data.linkedTo : {}
              }
              isLoading={cardsState.status === 'loading'}
              isSaving={isCardSaving}
              error={
                linkError ?? (cardsState.status === 'error' ? cardsState.error : null)
              }
              onLink={async (cardId) => {
                const updated = await setStudentCard(studentId, cardId);
                if (updated) await fetchStudents();
              }}
              onUnlink={async () => {
                const updated = await setStudentCard(studentId, null);
                if (updated) await fetchStudents();
              }}
            />
          )}
        </>
      )}

      {tab === 'activity' && (
        <>
          {isHope && (
            <Box sx={{ mb: 3 }}>
              {(hopeQueueState.status === 'idle' ||
                hopeQueueState.status === 'loading') && (
                <Skeleton
                  variant="rectangular"
                  height={140}
                  aria-label="Loading Hope billing"
                />
              )}
              {hopeQueueState.status === 'error' && (
                <Alert severity="error">
                  Could not load Hope billing: {hopeQueueState.error}
                </Alert>
              )}
              {hopeQueueState.status === 'success' && (
                <HopeStudentBilling
                  studentName="Hope billing"
                  entries={hopeQueueState.data.entries}
                  orders={hopeQueueState.data.orders}
                  products={hopeProducts}
                  defaultProductId={student.hopeProductId}
                  recording={hopeRecording}
                  isSavingOrder={isSavingHopeOrder}
                  onSaveOrder={(input) => saveHopeOrder({ ...input, studentId })}
                  onMarkInvoiced={async (lessonIds, emaReference) => {
                    const result = await recordHopeSubmissions(
                      lessonIds,
                      'submitted',
                      { emaReference }
                    );
                    if (result.skipped.length > 0) {
                      throw new Error(
                        result.skipped.map((s) => s.reason).join('; ')
                      );
                    }
                  }}
                />
              )}
            </Box>
          )}
          <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
            Lessons
          </Typography>
          <LessonActivity
            lessonsState={lessonsState}
            labelOf={activityLabel}
            isHope={isHope}
            hasCard={Boolean(cardLabel) && !chargeBlocked}
            instructors={instructors}
            highlightLessonId={chargeLessonId}
            busy={
              isSubmitting || chargePendingId !== null || pendingLessonId !== null
            }
            error={activityError}
            actions={lessonActionHandlers}
            replacementOf={(lesson) => replacements.get(lesson.id)}
            onAdd={
              instructors.length > 0 ? () => setAddLessonOpen(true) : undefined
            }
          />
          {!isHope && (
            <>
              <Typography variant="h6" component="h2" sx={{ mt: 4, mb: 1 }}>
                Billing
              </Typography>
              <BillingTable
                invoicesState={invoicesState}
                chargesState={chargesState}
                lessons={lessons}
                onNewInvoice={() => {
                  setEditingInvoice(undefined);
                  setInvoiceDialogOpen(true);
                }}
                onEditInvoice={(invoice) => {
                  setEditingInvoice(invoice);
                  setInvoiceDialogOpen(true);
                }}
                onSendInvoice={(invoice) =>
                  runInvoiceRowAction('Could not send the invoice', () =>
                    updateInvoice({ id: invoice.id, status: 'sent' })
                  )
                }
                onRecordPayment={(invoice, source: ManualInvoicePaymentSource) =>
                  runInvoiceRowAction('Could not record the payment', () =>
                    recordPayment({ id: invoice.id, source })
                  )
                }
                onVoidInvoice={(invoice) => setInvoiceToVoid(invoice)}
                onDeleteInvoice={(invoice) => setInvoiceToDelete(invoice)}
                chargePendingId={chargePendingId}
                error={chargeError}
                onCancelCharge={(id) => stopCharge(id, 'cancelled')}
                onWaiveCharge={(id, reason) => stopCharge(id, 'waived', reason)}
                onRetryCharge={
                  chargeBlocked
                    ? undefined
                    : (id) => chargeNow({ studentId, retryChargeId: id })
                }
              />
            </>
          )}
        </>
      )}

      {/* ---- Dialogs ---- */}
      <StudentForm
        open={editStudentOpen}
        onClose={() => setEditStudentOpen(false)}
        onSubmit={handleSaveStudent}
        student={student}
        instructors={instructors}
        billingRules={billingState.status === 'success' ? billingState.data.rules : []}
        hopeProducts={hopeProducts}
        instruments={instruments}
        isSubmitting={isSavingStudent}
      />
      <StandingScheduleDialog
        open={scheduleDialogOpen}
        schedule={editingSchedule}
        instructors={instructors}
        blocks={blocks}
        defaultTeacherId={student.primaryTeacherId}
        isSubmitting={schedulePendingId !== null}
        error={scheduleError}
        onClose={() => {
          setScheduleDialogOpen(false);
          setEditingSchedule(undefined);
        }}
        onSubmit={handleScheduleSubmit}
      />
      <ScheduleLessonDialog
        open={addLessonOpen}
        onClose={() => setAddLessonOpen(false)}
        studentId={student.id}
        defaultTeacherId={student.primaryTeacherId}
        instructors={instructors}
        blocks={blocks}
        defaultDurationMinutes={defaultDurationFor(student)}
        standingSchedule={activeSchedule}
        bookedAt={lessons
          .filter((l) => l.status !== 'cancelled')
          .map((l) => l.scheduledAt)}
        onCreateSingle={async (input: ScheduleSingleInput) => {
          await createLesson(input);
        }}
        onCreateSeries={async (input: ScheduleSeriesInput) => {
          await createLessonSeries(input);
        }}
        isSubmitting={isSubmitting}
      />
      <PushLessonsBackDialog
        moves={pushMoves}
        busy={pushBusy}
        error={pushError}
        onConfirm={confirmPushBack}
        onClose={() => setPushAnchor(null)}
      />
      <CancelLessonDialog
        lesson={cancellingLesson}
        variant={cancelVariant}
        paidFor={
          cancellingLesson !== null &&
          lessonBillingState(cancellingLesson.id, charges, invoices).kind !==
            'unbilled'
        }
        planFor={(scheduledAt) =>
          cancellingLesson
            ? planFillBlock(blocks, instructors, cancellingLesson, [scheduledAt])
            : {}
        }
        busy={pendingLessonId !== null}
        error={cancelError}
        onClose={() => setCancellingLesson(null)}
        onCancel={handleCancelOnly}
        onReschedule={handleReschedule}
        onGoVirtual={(lesson) => setVirtual(lesson, true)}
      />
      <EditLessonDialog
        open={!!editLesson}
        onClose={() => setEditLesson(undefined)}
        lesson={editLesson}
        primaryTeacherId={student.primaryTeacherId}
        instructors={instructors}
        blocks={blocks}
        onSubmit={handleEditSubmit}
        isSubmitting={isSubmitting}
      />
      <DeleteConfirmDialog
        open={!!deletingLesson}
        onClose={() => setDeletingLesson(null)}
        onConfirm={handleDeleteLesson}
        isDeleting={isSubmitting}
        title="Delete this lesson?"
        itemName={deletingLesson ? formatDay(deletingLesson.scheduledAt) : ''}
        confirmLabel="Delete the lesson"
        busyLabel="Deleting..."
        dismissLabel="Back"
        warningContent={
          deletingLesson && paidLessonIds.has(deletingLesson.id) ? (
            <Alert severity="warning">
              This lesson was paid for. The payment stays on the record; refund
              it in Square if the family should get the money back.
            </Alert>
          ) : undefined
        }
      />
      <Dialog open={settling !== null} onClose={() => setSettling(null)}>
        <DialogTitle>
          {settling?.method === 'card' ? 'Charge the card?' : 'Send an invoice?'}
        </DialogTitle>
        <DialogContent>
          {settleError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {settleError}
            </Alert>
          )}
          <DialogContentText>
            {settling &&
              (settling.method === 'card'
                ? `Charge ${money(priceOf(settling.lesson))} to ${cardLabel} for the lesson on ${formatDay(settling.lesson.scheduledAt)}.`
                : `Email the family an invoice for ${money(priceOf(settling.lesson))} for the lesson on ${formatDay(settling.lesson.scheduledAt)}.`)}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSettling(null)} disabled={isSubmitting}>
            Back
          </Button>
          <Button
            variant="contained"
            onClick={handleSettle}
            disabled={isSubmitting || (settling ? priceOf(settling.lesson) <= 0 : true)}
          >
            {settling?.method === 'card' ? 'Charge' : 'Send'}
          </Button>
        </DialogActions>
      </Dialog>
      <InvoiceBuilderDialog
        open={invoiceDialogOpen}
        onClose={() => {
          setInvoiceDialogOpen(false);
          setEditingInvoice(undefined);
        }}
        studentId={student.id}
        invoice={editingInvoice}
        lessons={lessons}
        lessonPriceCents={priceOf}
        charges={charges}
        invoices={invoices}
        onCreate={(input: CreateInvoiceInput) =>
          runInvoiceAction(() => createInvoice(input))
        }
        onUpdate={(input: UpdateInvoiceInput) =>
          runInvoiceAction(() => updateInvoice(input))
        }
        isSubmitting={isSubmitting}
      />
      <DeleteConfirmDialog
        open={!!invoiceToVoid}
        onClose={() => setInvoiceToVoid(null)}
        onConfirm={async () => {
          if (!invoiceToVoid) return;
          await runInvoiceRowAction('Could not void the invoice', () =>
            updateInvoice({ id: invoiceToVoid.id, status: 'void' })
          );
          setInvoiceToVoid(null);
        }}
        isDeleting={isSubmitting}
        title="Void this invoice?"
        itemName={
          invoiceToVoid
            ? `Invoice for ${invoiceToVoid.lineItems.length} line${
                invoiceToVoid.lineItems.length === 1 ? '' : 's'
              }`
            : ''
        }
        confirmationMessage={voidMessage}
        confirmLabel="Void the invoice"
        busyLabel="Voiding..."
        dismissLabel="Back"
      />
      <DeleteConfirmDialog
        open={!!invoiceToDelete}
        onClose={() => setInvoiceToDelete(null)}
        onConfirm={async () => {
          if (!invoiceToDelete) return;
          await runInvoiceRowAction('Could not delete the invoice', () =>
            deleteInvoice(invoiceToDelete.id)
          );
          setInvoiceToDelete(null);
        }}
        isDeleting={isSubmitting}
        title="Delete this draft invoice?"
        itemName={
          invoiceToDelete
            ? `Draft invoice with ${invoiceToDelete.lineItems.length} line${
                invoiceToDelete.lineItems.length === 1 ? '' : 's'
              }`
            : ''
        }
      />
    </>
  );
}
