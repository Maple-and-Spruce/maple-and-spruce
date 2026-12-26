'use client';

import { useState, useCallback, useMemo } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  Box,
  Typography,
  Button,
  Chip,
  Alert,
  Snackbar,
  Paper,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import StickyNote2OutlinedIcon from '@mui/icons-material/StickyNote2Outlined';
import type {
  Registration,
  RegistrationStatus,
} from '@maple/ts/domain';
import {
  describeClassForMove,
  formatPrivateHourStart,
  getBookableCapacity,
  isPrivateHoursClass,
  oneSessionPerDay,
} from '@maple/ts/domain';
import {
  PrivateHourRoster,
  RegistrationList,
  RegistrationDetailDialog,
  registrationNoteText,
} from '@maple/react/registrations';
import {
  useRegistrations,
  useRegistrationMoveTargets,
  useRegistrationHistory,
  useClasses,
  useClassWaitlist,
} from '../../../../../hooks';
import type { MoveChoice } from '@maple/react/registrations';
import type { UseRegistrationsFilters } from '@maple/react/data';

/**
 * `?registration=<id>` opens that registration, so an Inbox note row lands on
 * the note it is about.
 */
const REGISTRATION_PARAM = 'registration';

function formatDate(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatTime(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatPrice(cents: number): string {
  const dollars = cents / 100;
  return Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`;
}

export default function ClassRosterPage() {
  const params = useParams();
  const classId = params.classId as string;
  const router = useRouter();
  const searchParams = useSearchParams();
  const linkedRegistrationId = searchParams?.get(REGISTRATION_PARAM) ?? null;

  const [statusFilter, setStatusFilter] = useState<RegistrationStatus | ''>('');
  const [copySuccess, setCopySuccess] = useState(false);

  const filters: UseRegistrationsFilters = useMemo(
    () => ({
      classId,
      ...(statusFilter ? { status: statusFilter } : {}),
    }),
    [classId, statusFilter]
  );

  const {
    registrationsState,
    cancelRegistration,
    updateRegistration,
    moveRegistration,
  } = useRegistrations(filters, { confirmed: true }); // refunds are made here

  const { waitlistState } = useClassWaitlist(classId);

  const { classesState } = useClasses();

  const currentClass = useMemo(() => {
    if (classesState.status !== 'success') return null;
    return classesState.data.find((c) => c.id === classId) ?? null;
  }, [classesState, classId]);

  const classes = useMemo(
    () => (classesState.status === 'success' ? classesState.data : []),
    [classesState]
  );

  const registrations = useMemo(
    () =>
      registrationsState.status === 'success'
        ? registrationsState.data
        : [],
    [registrationsState]
  );

  // Notes on registrations still holding a seat: the ones to read before class.
  const notedCount = useMemo(
    () =>
      registrations.filter(
        (r) =>
          (r.status === 'confirmed' || r.status === 'pending') &&
          registrationNoteText(r.notes)
      ).length,
    [registrations]
  );

  const confirmedRegistrations = useMemo(
    () => registrations.filter((r) => r.status === 'confirmed' || r.status === 'pending'),
    [registrations]
  );

  const spotsFilled = useMemo(
    () => confirmedRegistrations.reduce((sum, r) => sum + r.quantity, 0),
    [confirmedRegistrations]
  );

  // A private-hours class sells hours: one group each.
  const privateHours = !!currentClass && isPrivateHoursClass(currentClass);

  // Detail dialog: by id (picked, else from the link), so a save shows the
  // registration as it now is.
  const [pickedId, setPickedId] = useState<string | null>(null);
  const selectedId = pickedId ?? linkedRegistrationId;
  const selectedRegistration = useMemo(
    () =>
      selectedId
        ? (registrations.find((r) => r.id === selectedId) ?? null)
        : null,
    [registrations, selectedId]
  );

  const { historyState, refetchHistory } = useRegistrationHistory(selectedId);

  const handleViewDetail = useCallback((registration: Registration) => {
    setPickedId(registration.id);
  }, []);

  const handleCloseDetail = useCallback(() => {
    setPickedId(null);
    if (linkedRegistrationId) {
      router.replace(`/classes/${classId}/roster`, { scroll: false });
    }
  }, [linkedRegistrationId, router, classId]);

  const handleCancel = useCallback(
    async (
      id: string,
      refund: boolean,
      refundedInSquare?: boolean,
      refundCents?: number
    ) => {
      try {
        return await cancelRegistration(
          id,
          refund,
          refundedInSquare,
          refundCents
        );
      } finally {
        // A refund that failed is in the history too.
        void refetchHistory();
      }
    },
    [cancelRegistration, refetchHistory]
  );

  const [isPickingMove, setIsPickingMove] = useState(false);
  const moveTargetsState = useRegistrationMoveTargets(
    isPickingMove ? selectedId : null
  );
  const handleMove = useCallback(
    async (id: string, choice: MoveChoice) => {
      const moved = await moveRegistration({ id, ...choice });
      void refetchHistory();
      return moved;
    },
    [moveRegistration, refetchHistory]
  );

  const handleUpdateStaffNotes = useCallback(
    async (id: string, staffNotes: string) => {
      await updateRegistration({ id, staffNotes });
    },
    [updateRegistration]
  );

  const handleCopyEmails = useCallback(() => {
    const emails = confirmedRegistrations
      .map((r) => r.customerEmail)
      .filter((email, index, arr) => arr.indexOf(email) === index) // dedupe
      .join(', ');

    navigator.clipboard.writeText(emails).then(() => {
      setCopySuccess(true);
    });
  }, [confirmedRegistrations]);

  const waitlistEntries = useMemo(
    () => (waitlistState.status === 'success' ? waitlistState.data : []),
    [waitlistState]
  );

  const handleCopyWaitlistEmails = useCallback(() => {
    const emails = waitlistEntries
      .map((e) => e.email)
      .filter((email, index, arr) => arr.indexOf(email) === index) // dedupe
      .join(', ');

    navigator.clipboard.writeText(emails).then(() => {
      setCopySuccess(true);
    });
  }, [waitlistEntries]);

  const classMap = useMemo(
    () => new Map(classes.map((c) => [c.id, c.name])),
    [classes]
  );
  const classLabel = useCallback(
    (id: string) => {
      const found = classes.find((c) => c.id === id);
      return found && describeClassForMove(found);
    },
    [classes]
  );

  const renderWaitlistBody = () => {
    if (
      waitlistState.status === 'loading' ||
      waitlistState.status === 'idle'
    ) {
      return (
        <Skeleton variant="rectangular" height={120} sx={{ borderRadius: 2 }} />
      );
    }
    if (waitlistState.status === 'error') {
      return <Alert severity="error">{waitlistState.error}</Alert>;
    }
    if (waitlistEntries.length === 0) {
      return (
        <Paper sx={{ p: 3, textAlign: 'center' }}>
          <Typography variant="body2" color="textSecondary">
            No one is on the waitlist for this class.
          </Typography>
        </Paper>
      );
    }
    return (
      <TableContainer component={Paper}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>#</TableCell>
              <TableCell>Email</TableCell>
              {privateHours && <TableCell>Hour</TableCell>}
              <TableCell>Joined</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {waitlistEntries.map((entry, index) => (
              <TableRow key={entry.id}>
                <TableCell>{index + 1}</TableCell>
                <TableCell>{entry.email}</TableCell>
                {privateHours && (
                  <TableCell>
                    {entry.slotStart
                      ? formatPrivateHourStart(entry.slotStart)
                      : 'Any hour'}
                  </TableCell>
                )}
                <TableCell>
                  {formatDate(entry.createdAt)} at {formatTime(entry.createdAt)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    );
  };

  return (
    <>
      {/* Back link */}
      <Button
        startIcon={<ArrowBackIcon />}
        href="/classes"
        sx={{ mb: 2 }}
        size="small"
      >
        Back to Classes
      </Button>
      {/* Class Header */}
      {classesState.status === 'loading' ? (
        <Skeleton variant="rectangular" height={120} sx={{ mb: 3, borderRadius: 2 }} />
      ) : currentClass ? (
        <Paper sx={{ p: 3, mb: 3 }}>
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              flexWrap: 'wrap',
              gap: 2,
            }}
          >
            <Box>
              <Typography variant="h4" component="h1" gutterBottom>
                {currentClass.name}
              </Typography>
              <Typography variant="body1" color="textSecondary">
                {privateHours ? (
                  <>
                    Private group hours &middot;{' '}
                    {(() => {
                      const days = oneSessionPerDay(currentClass.sessions).length;
                      return `${days} day${days === 1 ? '' : 's'}, ${currentClass.sessions.length} hours`;
                    })()}{' '}
                    &middot; up to {currentClass.capacity} per group
                  </>
                ) : (
                  <>
                    {(() => {
                      const first = currentClass.sessions?.[0];
                      if (!first) return '';
                      return `${formatDate(first.dateTime)} at ${formatTime(first.dateTime)}`;
                    })()}{currentClass.sessions.length > 1 ? ` (+${currentClass.sessions.length - 1} more)` : ''} &middot;{' '}
                    {currentClass.durationMinutes} min
                  </>
                )}
              </Typography>
              {currentClass.location && (
                <Typography variant="body2" color="textSecondary">
                  {currentClass.location}
                </Typography>
              )}
            </Box>
            <Box sx={{ textAlign: 'right' }}>
              <Typography variant="h5" sx={{
                fontWeight: 700
              }}>
                {spotsFilled} / {getBookableCapacity(currentClass)}
              </Typography>
              <Typography variant="body2" color="textSecondary">
                {privateHours ? 'hours booked' : 'spots filled'}
              </Typography>
              <Typography variant="body2" color="textSecondary" sx={{ mt: 0.5 }}>
                {formatPrice(currentClass.priceCents)} per {privateHours ? 'group' : 'spot'}
              </Typography>
            </Box>
          </Box>
        </Paper>
      ) : (
        <Alert severity="error" sx={{ mb: 3 }}>
          Class not found
        </Alert>
      )}
      {/* Actions Bar */}
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          mb: 2,
          flexWrap: 'wrap',
          gap: 2,
        }}
      >
        <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
          <Typography variant="h6">Roster</Typography>
          {registrationsState.status === 'success' && (
            <Chip
              label={`${registrations.length} registration${registrations.length === 1 ? '' : 's'}`}
              size="small"
            />
          )}
          {registrationsState.status === 'success' && notedCount > 0 && (
            <Chip
              icon={<StickyNote2OutlinedIcon />}
              label={`${notedCount} with ${notedCount === 1 ? 'a note' : 'notes'}`}
              size="small"
              color="warning"
              variant="outlined"
            />
          )}
        </Box>

        <Box sx={{ display: 'flex', gap: 2 }}>
          <FormControl size="small" sx={{ minWidth: 150 }}>
            <InputLabel>Status</InputLabel>
            <Select
              value={statusFilter}
              label="Status"
              onChange={(e) =>
                setStatusFilter(e.target.value as RegistrationStatus | '')
              }
            >
              <MenuItem value="">All</MenuItem>
              <MenuItem value="confirmed">Confirmed</MenuItem>
              <MenuItem value="pending">Pending</MenuItem>
              <MenuItem value="cancelled">Cancelled</MenuItem>
              <MenuItem value="refunded">Refunded</MenuItem>
              <MenuItem value="no-show">No Show</MenuItem>
            </Select>
          </FormControl>

          <Button
            variant="outlined"
            startIcon={<ContentCopyIcon />}
            onClick={handleCopyEmails}
            disabled={confirmedRegistrations.length === 0}
            size="small"
          >
            Copy Emails ({confirmedRegistrations.length})
          </Button>
        </Box>
      </Box>
      {/* Private hours: who has each hour, by day */}
      {privateHours && currentClass && (
        <Box sx={{ mb: 3 }}>
          <PrivateHourRoster
            classItem={currentClass}
            registrationsState={registrationsState}
            onViewDetail={handleViewDetail}
            waitlistEntries={waitlistEntries}
          />
          <Typography variant="subtitle2" color="textSecondary" sx={{ mt: 3 }}>
            All registrations, including cancelled
          </Typography>
        </Box>
      )}
      {/* Registrations Table */}
      <RegistrationList
        registrationsState={registrationsState}
        classes={classes}
        onViewDetail={handleViewDetail}
      />
      {/* Waitlist */}
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          mt: 4,
          mb: 2,
          flexWrap: 'wrap',
          gap: 2,
        }}
      >
        <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
          <Typography variant="h6">Waitlist</Typography>
          {waitlistState.status === 'success' && (
            <Chip
              label={`${waitlistEntries.length} waiting`}
              size="small"
              color={waitlistEntries.length > 0 ? 'primary' : 'default'}
            />
          )}
        </Box>
        <Button
          variant="outlined"
          startIcon={<ContentCopyIcon />}
          onClick={handleCopyWaitlistEmails}
          disabled={waitlistEntries.length === 0}
          size="small"
        >
          Copy Emails ({waitlistEntries.length})
        </Button>
      </Box>
      {renderWaitlistBody()}
      {/* Detail Dialog */}
      <RegistrationDetailDialog
        open={!!selectedRegistration}
        onClose={handleCloseDetail}
        registration={selectedRegistration}
        className={
          selectedRegistration
            ? classMap.get(selectedRegistration.classId)
            : undefined
        }
        historyState={historyState}
        onCancel={handleCancel}
        onUpdateStaffNotes={handleUpdateStaffNotes}
        classLabel={classLabel}
        moveTargetsState={moveTargetsState}
        onMovePickerOpen={setIsPickingMove}
        onMove={handleMove}
      />
      {/* Copy success toast */}
      <Snackbar
        open={copySuccess}
        autoHideDuration={3000}
        onClose={() => setCopySuccess(false)}
        message="Email addresses copied to clipboard"
      />
    </>
  );
}
