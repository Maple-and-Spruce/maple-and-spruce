'use client';

import { useState, useCallback, useMemo } from 'react';
import {
  Box,
  Typography,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
} from '@mui/material';
import type {
  Registration,
  RegistrationSource,
  RegistrationStatus,
} from '@maple/ts/domain';
import { describeClassForMove } from '@maple/ts/domain';
import {
  RegistrationList,
  RegistrationDetailDialog,
} from '@maple/react/registrations';
import {
  useRegistrations,
  useRegistrationMoveTargets,
  useRegistrationHistory,
  useClasses,
} from '../../../hooks';
import type { MoveChoice } from '@maple/react/registrations';
import type { UseRegistrationsFilters } from '@maple/react/data';

export default function RegistrationsPage() {
  // Filters
  const [filters, setFilters] = useState<UseRegistrationsFilters>({});

  const {
    registrationsState,
    cancelRegistration,
    updateRegistration,
    moveRegistration,
  } = useRegistrations(filters, { confirmed: true }); // refunds are made here

  // Fetch all classes for name lookup
  const { classesState } = useClasses();

  const classes = useMemo(
    () => (classesState.status === 'success' ? classesState.data : []),
    [classesState]
  );

  // Detail dialog state: by id, so a save shows the registration as it now is.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedRegistration = useMemo(
    () =>
      selectedId && registrationsState.status === 'success'
        ? (registrationsState.data.find((r) => r.id === selectedId) ?? null)
        : null,
    [selectedId, registrationsState]
  );

  const { historyState, refetchHistory } = useRegistrationHistory(selectedId);

  const handleViewDetail = useCallback((registration: Registration) => {
    setSelectedId(registration.id);
  }, []);

  const handleCloseDetail = useCallback(() => {
    setSelectedId(null);
  }, []);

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

  return (
    <>
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          mb: 3,
        }}
      >
        <Typography variant="h4" component="h1">
          Registrations
        </Typography>
      </Box>

      {/* Filters */}
      <Box sx={{ display: 'flex', gap: 2, mb: 2 }}>
        <FormControl size="small" sx={{ minWidth: 200 }}>
          <InputLabel>Filter by Class</InputLabel>
          <Select
            value={filters.classId ?? ''}
            label="Filter by Class"
            onChange={(e) =>
              setFilters((prev) => ({
                ...prev,
                classId: e.target.value || undefined,
              }))
            }
          >
            <MenuItem value="">
              <em>All Classes</em>
            </MenuItem>
            {classes.map((c) => (
              <MenuItem key={c.id} value={c.id}>
                {c.name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        <FormControl size="small" sx={{ minWidth: 150 }}>
          <InputLabel>Filter by Status</InputLabel>
          <Select
            value={filters.status ?? ''}
            label="Filter by Status"
            onChange={(e) =>
              setFilters((prev) => ({
                ...prev,
                status: (e.target.value as RegistrationStatus) || undefined,
              }))
            }
          >
            <MenuItem value="">
              <em>All Statuses</em>
            </MenuItem>
            <MenuItem value="pending">Pending</MenuItem>
            <MenuItem value="confirmed">Confirmed</MenuItem>
            <MenuItem value="cancelled">Cancelled</MenuItem>
            <MenuItem value="refunded">Refunded</MenuItem>
            <MenuItem value="no-show">No Show</MenuItem>
          </Select>
        </FormControl>

        <FormControl size="small" sx={{ minWidth: 150 }}>
          <InputLabel>Filter by Source</InputLabel>
          <Select
            value={filters.source ?? ''}
            label="Filter by Source"
            onChange={(e) =>
              setFilters((prev) => ({
                ...prev,
                source: (e.target.value as RegistrationSource) || undefined,
              }))
            }
          >
            <MenuItem value="">
              <em>All Sources</em>
            </MenuItem>
            <MenuItem value="web">Web</MenuItem>
            <MenuItem value="pos">POS (in person)</MenuItem>
          </Select>
        </FormControl>
      </Box>

      <RegistrationList
        registrationsState={registrationsState}
        classes={classes}
        onViewDetail={handleViewDetail}
        linkClasses
      />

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
    </>
  );
}
