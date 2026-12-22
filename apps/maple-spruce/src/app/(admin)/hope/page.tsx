'use client';

import { useState } from 'react';
import { Alert, Box, Button, Skeleton, Stack, Typography } from '@mui/material';
import HistoryIcon from '@mui/icons-material/History';
import { httpsCallableFromURL } from 'firebase/functions';
import {
  getMapleFunctions,
  routerCallableUrl,
} from '@maple/ts/firebase/firebase-config';
import type {
  CreateLessonSeriesRequest,
  CreateLessonSeriesResponse,
} from '@maple/ts/firebase/api-types';
import {
  BackfillLessonsDialog,
  HopeProductsCard,
  HopeShareLinks,
  HopeStudentBilling,
} from '@maple/react/lessons';
import { errorMessageFor, formatHopePrice } from '@maple/ts/domain';
import {
  useHopeProducts,
  useHopeQueue,
  useStudents,
  useInstructors,
} from '../../../hooks';

/**
 * Hope Scholarship billing (legacy #799).
 *
 * The one screen that answers "what have we taught and not invoiced in the EMA
 * portal". One card per Hope student: their EMA orders, the taught lessons
 * those orders have room for (ready to invoice), and the ones that need the
 * family to order more. Grouped by student because that is how the portal is
 * worked, one family at a time. Hope invoices through EMA, never through
 * Square, so none of this touches `Invoice`.
 */
export default function HopePage() {
  const {
    queueState,
    fetchQueue,
    recordSubmissions,
    recording,
    saveOrder,
    isSavingOrder,
  } = useHopeQueue();
  const { studentsState } = useStudents();
  const { productsState, isSaving: isSavingProduct, saveProduct } =
    useHopeProducts();
  const { instructorsState } = useInstructors();

  const [backfillOpen, setBackfillOpen] = useState(false);
  const [isBackfilling, setIsBackfilling] = useState(false);
  const [backfillError, setBackfillError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const students =
    studentsState.status === 'success' ? studentsState.data : [];
  const instructors =
    instructorsState.status === 'success' ? instructorsState.data : [];

  const products =
    productsState.status === 'success' ? productsState.data : [];

  const handleMarkInvoiced = async (
    lessonIds: string[],
    emaReference?: string,
  ) => {
    const result = await recordSubmissions(lessonIds, 'submitted', {
      emaReference,
    });
    // Skips are reported rather than thrown, so say so instead of silently
    // recording fewer claims than were asked for.
    setNotice(
      result.skipped.length > 0
        ? `Recorded ${result.recordedLessonIds.length}. Skipped ${result.skipped.length}: ${result.skipped
            .map((s) => s.reason)
            .join('; ')}`
        : null,
    );
  };

  const handleBackfill = async (input: {
    studentId: string;
    teacherId: string;
    durationMinutes: number;
    scheduledAts: Date[];
  }) => {
    setIsBackfilling(true);
    setBackfillError(null);
    try {
      const fn = httpsCallableFromURL<
        CreateLessonSeriesRequest,
        CreateLessonSeriesResponse
      >(getMapleFunctions(), routerCallableUrl('lessons', 'createLessonSeries'));
      await fn({
        ...input,
        // Already taught. This is what makes the lessons claimable, and what
        // exempts them from block attribution server-side.
        status: 'rendered',
        blockId: null,
      });
      setBackfillOpen(false);
      await fetchQueue();
    } catch (err) {
      setBackfillError(
        errorMessageFor(err, 'They may not have been recorded. Check the student first.'),
      );
    } finally {
      setIsBackfilling(false);
    }
  };

  return (
    <Box>
      <Stack
        direction="row"
        sx={{
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          mb: 1,
          gap: 2,
          flexWrap: 'wrap'
        }}>
        <Box>
          <Typography variant="h4" gutterBottom>
            Hope Scholarship billing
          </Typography>
          <Typography variant="body2" color="textSecondary">
            Rendered lessons for Hope students, and what has been claimed from
            the EMA portal. Hope pays only for services rendered, so no-shows
            never appear here.
          </Typography>
        </Box>
        <Button
          variant="outlined"
          startIcon={<HistoryIcon />}
          onClick={() => setBackfillOpen(true)}
        >
          Record past lessons
        </Button>
      </Stack>
      <Box sx={{ mt: 2 }}>
        <HopeShareLinks productsState={productsState} />
      </Box>
      {notice && (
        <Alert severity="warning" sx={{ my: 2 }} onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}
      <Box sx={{ mt: 3 }}>
        {queueState.status === 'loading' && (
          <Skeleton variant="rectangular" height={320} />
        )}
        {queueState.status === 'error' && (
          <Alert severity="error">{queueState.error}</Alert>
        )}
        {queueState.status === 'success' && (() => {
          const { entries, orders, totals } = queueState.data;
          const hopeStudents = students.filter((st) => st.isHopeScholarship);
          const withWork = hopeStudents.filter(
            (st) =>
              entries.some((e) => e.studentId === st.id) ||
              orders.some((o) => o.studentId === st.id),
          );
          return (
            <>
              <Stack direction="row" spacing={3} sx={{ mb: 3, flexWrap: 'wrap' }}>
                <Box>
                  <Typography variant="overline" color="textSecondary">
                    Ready to invoice
                  </Typography>
                  <Typography variant="h5">
                    {formatHopePrice(totals.readyCents)}
                  </Typography>
                  <Typography variant="caption" color="textSecondary">
                    {totals.readyCount} lessons
                  </Typography>
                </Box>
                <Box>
                  <Typography variant="overline" color="textSecondary">
                    Need an order
                  </Typography>
                  <Typography variant="h5">{totals.needsOrderCount}</Typography>
                  <Typography variant="caption" color="textSecondary">
                    taught lessons
                  </Typography>
                </Box>
                <Box>
                  <Typography variant="overline" color="textSecondary">
                    Invoiced
                  </Typography>
                  <Typography variant="h5">
                    {formatHopePrice(totals.invoicedCents)}
                  </Typography>
                  <Typography variant="caption" color="textSecondary">
                    {totals.invoicedCount} lessons
                  </Typography>
                </Box>
              </Stack>
              {totals.unpricedCount > 0 && (
                // Prices come only from EMA products; a student on none has
                // lessons with no price, which none of the totals above count.
                <Alert severity="warning" sx={{ mb: 3 }}>
                  {totals.unpricedCount === 1
                    ? '1 taught lesson has no price'
                    : `${totals.unpricedCount} taught lessons have no price`}{' '}
                  because the student is on no EMA product. Unpriced lessons are
                  left out of the totals above; set the product on the
                  student&apos;s page.
                </Alert>
              )}
              {withWork.length === 0 && (
                <Alert severity="info">
                  No taught Hope lessons or EMA orders yet.
                </Alert>
              )}
              {withWork.map((student) => (
                <HopeStudentBilling
                  key={student.id}
                  studentName={student.name}
                  studentHref={`/students/${student.id}`}
                  entries={entries.filter((e) => e.studentId === student.id)}
                  orders={orders.filter((o) => o.studentId === student.id)}
                  products={products}
                  defaultProductId={student.hopeProductId}
                  recording={recording}
                  isSavingOrder={isSavingOrder}
                  onSaveOrder={(input) =>
                    saveOrder({ ...input, studentId: student.id })
                  }
                  onMarkInvoiced={handleMarkInvoiced}
                />
              ))}
            </>
          );
        })()}
      </Box>
      {/*
        Below the queue: the products are set up once and rarely touched, the
        queue is the daily work. A price change re-prices unclaimed lessons,
        so saving one reloads the queue.
      */}
      <Box sx={{ mt: 4 }}>
        <HopeProductsCard
          productsState={productsState}
          isSaving={isSavingProduct}
          onSave={saveProduct}
        />
      </Box>
      <BackfillLessonsDialog
        open={backfillOpen}
        students={students}
        instructors={instructors}
        isSubmitting={isBackfilling}
        error={backfillError}
        onClose={() => {
          setBackfillError(null);
          setBackfillOpen(false);
        }}
        onSubmit={handleBackfill}
      />
    </Box>
  );
}
