'use client';

import { useMemo } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Chip,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteIcon from '@mui/icons-material/Delete';
import PeopleIcon from '@mui/icons-material/People';
import EventIcon from '@mui/icons-material/Event';
import type {
  Class,
  ClassCategory,
  Instructor,
  RequestState,
} from '@maple/ts/domain';
import {
  formatClassPrice,
  formatWeekdayTimeBlock,
  getBookableCapacity,
  getSessionStartTimes,
  isPrivateHoursClass,
} from '@maple/ts/domain';
import { DataTable, type DataTableColumn } from '@maple/react/ui/data-table';

interface ClassTableProps {
  classesState: RequestState<Class[]>;
  instructors?: Instructor[];
  categories?: ClassCategory[];
  /** Map of classId → number of active (pending+confirmed) registrations. */
  registrationCounts?: Map<string, number>;
  /** Map of classId → number of people on the class waitlist. */
  waitlistCounts?: Map<string, number>;
  onEdit: (classItem: Class) => void;
  onDelete: (classItem: Class) => void;
  onDuplicate?: (classItem: Class) => void;
  onViewRoster?: (classItem: Class) => void;
  duplicatingClassId?: string;
}

const statusColors: Record<
  string,
  'success' | 'default' | 'error' | 'warning'
> = {
  published: 'success',
  draft: 'default',
  cancelled: 'error',
  completed: 'warning',
};

/**
 * The part of the day a private-hours class's hours cover, from the earliest
 * start to the end of the latest hour: "10:00 AM–2:00 PM". Undefined when the
 * class has no hours yet.
 */
function privateHoursSpan(
  sessions: Class['sessions'],
  durationMinutes: number
): string | undefined {
  const starts = getSessionStartTimes(sessions);
  if (starts.length === 0) return undefined;
  const clock = (minutes: number): string => {
    const d = new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60);
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  };
  const first = starts[0].hours * 60 + starts[0].minutes;
  const last = starts[starts.length - 1];
  const end = last.hours * 60 + last.minutes + durationMinutes;
  return `${clock(first)}–${clock(end)}`;
}

interface ClassRow {
  id: string;
  classItem: Class;
  name: string;
  imageUrl?: string;
  /** Staff pick for the large card on /upcoming-classes. */
  isFeatured: boolean;
  isPrivateHours: boolean;
  /** Weekly-planning schedule summary — day(s) of week + time block, dates secondary. */
  dayDisplay: string;
  timeBlockDisplay: string;
  dateRangeDisplay: string;
  sessionCount: number;
  weekdaySortKey: number;
  dateSortKey: number;
  instructorName: string;
  categoryName: string;
  filled: number;
  capacity: number;
  waitlist: number;
  priceCents: number;
  status: Class['status'];
}

export function ClassTable({
  classesState,
  instructors = [],
  categories = [],
  registrationCounts,
  waitlistCounts,
  onEdit,
  onDelete,
  onDuplicate,
  onViewRoster,
  duplicatingClassId,
}: ClassTableProps) {
  const instructorMap = useMemo(
    () => new Map(instructors.map((i) => [i.id, i.name])),
    [instructors]
  );
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  );

  const rows = useMemo<ClassRow[]>(() => {
    if (classesState.status !== 'success') return [];
    return classesState.data.map((classItem) => {
      const schedule = formatWeekdayTimeBlock(
        classItem.sessions.map((s) => s.dateTime),
        classItem.durationMinutes
      );
      const privateHours = isPrivateHoursClass(classItem);
      return {
        id: classItem.id,
        classItem,
        name: classItem.name,
        imageUrl: classItem.imageUrl,
        isFeatured: classItem.isFeatured === true,
        isPrivateHours: privateHours,
        dayDisplay: schedule.dayDisplay,
        // Private hours start at several times a day, which reads as
        // "Varies"; show the span the hours cover instead.
        timeBlockDisplay: privateHours
          ? privateHoursSpan(classItem.sessions, classItem.durationMinutes) ??
            schedule.timeBlockDisplay
          : schedule.timeBlockDisplay,
        dateRangeDisplay: schedule.dateRangeDisplay,
        sessionCount: schedule.count,
        weekdaySortKey: schedule.weekdaySortKey,
        dateSortKey: schedule.dateSortKey,
        instructorName: classItem.instructorId
          ? instructorMap.get(classItem.instructorId) ?? '—'
          : '—',
        categoryName: classItem.categoryId
          ? categoryMap.get(classItem.categoryId) ?? '—'
          : '—',
        filled: registrationCounts?.get(classItem.id) ?? 0,
        // Hours for a private-hours class (one group each), seats otherwise.
        capacity: getBookableCapacity(classItem),
        waitlist: waitlistCounts?.get(classItem.id) ?? 0,
        priceCents: classItem.priceCents,
        status: classItem.status,
      };
    });
  }, [classesState, instructorMap, categoryMap, registrationCounts, waitlistCounts]);

  const rowsState = useMemo<RequestState<ClassRow[]>>(
    () => (classesState.status === 'success' ? { status: 'success', data: rows } : classesState),
    [classesState, rows]
  );

  const columns = useMemo<DataTableColumn<ClassRow>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Class',
        size: 220,
        cell: ({ row: { original: item } }) => (
          <Stack direction="row" spacing={1.5} sx={{
            alignItems: 'center'
          }}>
            <Avatar
              variant="rounded"
              src={item.imageUrl}
              alt=""
              sx={{
                width: 40,
                height: 40,
                bgcolor: 'grey.100',
                color: 'grey.500',
              }}
            >
              <EventIcon fontSize="small" />
            </Avatar>
            <Typography variant="body2" sx={{ fontWeight: 500 }}>
              {item.name}
            </Typography>
            {item.isFeatured && (
              <Chip label="Featured" size="small" color="primary" variant="outlined" />
            )}
            {item.isPrivateHours && (
              <Chip label="Private hours" size="small" variant="outlined" />
            )}
          </Stack>
        ),
      },
      {
        accessorKey: 'weekdaySortKey',
        header: 'Day / Time',
        size: 150,
        cell: ({ row: { original: item } }) =>
          item.dayDisplay ? (
            <Box
              sx={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                minWidth: 0,
              }}
            >
              <Typography
                component="span"
                variant="body2"
                noWrap
                sx={{ fontWeight: 500, lineHeight: 1.35 }}
              >
                {item.dayDisplay}
              </Typography>
              <Typography
                component="span"
                variant="caption"
                color="textSecondary"
                noWrap
                sx={{ lineHeight: 1.35 }}
              >
                {item.timeBlockDisplay}
              </Typography>
            </Box>
          ) : (
            <Typography variant="body2" color="textSecondary">
              No dates set
            </Typography>
          ),
      },
      {
        accessorKey: 'dateSortKey',
        header: 'Dates',
        size: 160,
        cell: ({ row: { original: item } }) =>
          item.sessionCount > 0 ? (
            <Box
              sx={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                minWidth: 0,
              }}
            >
              <Typography component="span" variant="body2" noWrap sx={{ lineHeight: 1.35 }}>
                {item.dateRangeDisplay}
              </Typography>
              <Typography
                component="span"
                variant="caption"
                color="textSecondary"
                noWrap
                sx={{ lineHeight: 1.35 }}
              >
                {item.sessionCount}{' '}
                {item.isPrivateHours ? 'hour' : 'session'}
                {item.sessionCount === 1 ? '' : 's'}
              </Typography>
            </Box>
          ) : (
            <Typography variant="body2" color="textSecondary">
              —
            </Typography>
          ),
      },
      {
        accessorKey: 'instructorName',
        header: 'Instructor',
        size: 150,
      },
      {
        accessorKey: 'filled',
        header: 'Filled',
        size: 105,
        cell: ({ row: { original: item } }) => {
          const { filled, capacity } = item;
          const isFull = capacity > 0 && filled >= capacity;
          return (
            <Typography
              variant="body2"
              color={isFull ? 'error' : 'textPrimary'}
              sx={{ fontWeight: isFull ? 600 : 400 }}
            >
              {filled}/{capacity}
              {item.isPrivateHours ? ' hrs' : ''}
            </Typography>
          );
        },
      },
      {
        accessorKey: 'waitlist',
        header: 'Waitlist',
        size: 120,
        cell: ({ row: { original: item } }) => {
          const { waitlist } = item;
          if (waitlist === 0) {
            return (
              <Typography variant="body2" color="textDisabled">
                —
              </Typography>
            );
          }
          return <Chip label={waitlist} size="small" color="primary" />;
        },
      },
      {
        accessorKey: 'priceCents',
        header: 'Price',
        size: 100,
        cell: ({ row }) => formatClassPrice(row.original.priceCents ?? 0),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        size: 120,
        cell: ({ row: { original: item } }) => (
          <Chip
            label={item.status}
            size="small"
            color={statusColors[item.status]}
          />
        ),
      },
      {
        accessorKey: 'categoryName',
        header: 'Category',
        size: 140,
      },
      {
        id: 'actions',
        header: 'Actions',
        size: 190,
        enableSorting: false,
        meta: { align: 'right' },
        cell: ({ row: { original: item } }) => {
          const classItem = item.classItem;
          return (
            <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end' }}>
              {onViewRoster && (
                <Tooltip title="View roster">
                  <IconButton
                    onClick={() => onViewRoster(classItem)}
                    size="small"
                    aria-label="View Roster"
                    color="primary"
                  >
                    <PeopleIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              )}
              <Tooltip title="Edit">
                <IconButton
                  onClick={() => onEdit(classItem)}
                  size="small"
                  aria-label="Edit"
                >
                  <EditIcon fontSize="small" />
                </IconButton>
              </Tooltip>
              {onDuplicate && (
                <Tooltip title="Copy class">
                  <span>
                    <IconButton
                      onClick={() => onDuplicate(classItem)}
                      size="small"
                      aria-label="Copy class"
                      disabled={duplicatingClassId === classItem.id}
                    >
                      <ContentCopyIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              )}
              <Tooltip title="Delete">
                <IconButton
                  onClick={() => onDelete(classItem)}
                  size="small"
                  aria-label="Delete"
                  color="error"
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </Stack>
          );
        },
      },
    ],
    [onEdit, onDelete, onDuplicate, onViewRoster, duplicatingClassId]
  );

  if (classesState.status === 'error') {
    return (
      <Alert severity="error">
        Failed to load classes: {classesState.error}
      </Alert>
    );
  }

  if (classesState.status === 'success' && rows.length === 0) {
    return (
      <Box sx={{ textAlign: 'center', py: 8, color: 'text.secondary' }}>
        <Typography variant="h6">No classes match your filters</Typography>
        <Typography>
          Try clearing filters or click &quot;Add Class&quot; to create one.
        </Typography>
      </Box>
    );
  }

  return (
    <DataTable
      label="Classes"
      rowsState={rowsState}
      columns={columns}
      getRowId={(row) => row.id}
      initialSort={{ id: 'dateSortKey', desc: false }}
      pinned={{ end: ['actions'] }}
      emptyMessage="No classes match your filters"
    />
  );
}
