'use client';

/**
 * A student's standing arrangement (legacy #797).
 *
 * This is what Katie and Nathan actually think in — "Tuesdays at 4:00, thirty
 * minutes, with Nathan" — and what they now edit. Before this, the same fact
 * existed only as twelve rows of concrete lessons, so moving a student to a new
 * day meant editing every one of them.
 *
 * Changing the arrangement is **one edit**, and it deliberately does not
 * rewrite lessons already on the books: some are taught, invoiced, or paid. The
 * new pattern applies going forward. The card says so, because "I changed the
 * day and next week didn't move" is otherwise a confusing surprise.
 */

import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Paper,
  Skeleton,
  Stack,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import EventRepeatIcon from '@mui/icons-material/EventRepeat';
import type {
  Instructor,
  RequestState,
  StudentLessonSchedule,
} from '@maple/ts/domain';
import { SCHEDULE_TIME_ZONE, WEEKDAY_LONG, cadenceLabel } from '@maple/ts/domain';
import { RoomName } from '@maple/react/rooms';
import { formatMinutes } from './block-format';

export interface StandingScheduleCardProps {
  /**
   * The whole request, not just its data. Handed only an array, the card could
   * not tell "still loading" from "has none", and said "No standing schedule"
   * for every student until the fetch landed.
   */
  schedulesState: RequestState<StudentLessonSchedule[]>;
  instructors: Instructor[];
  /** Id of the schedule currently saving, if any. */
  pendingId?: string | null;
  onAdd: () => void;
  onEdit: (schedule: StudentLessonSchedule) => void;
  onEnd: (schedule: StudentLessonSchedule) => void;
}

/** "Tuesdays at 4:00 PM" — how a person says it out loud. */
export function describeSchedule(
  schedule: Pick<
    StudentLessonSchedule,
    'dayOfWeek' | 'startMinutes' | 'intervalWeeks'
  >
): string {
  const when = `${WEEKDAY_LONG[schedule.dayOfWeek]}s at ${formatMinutes(schedule.startMinutes)}`;
  // A biweekly arrangement read as "Mondays at 4:00 PM" — identical to a weekly
  // one (#106). Katie has alternating students, so a cadence the summary does
  // not mention is a cadence nobody can check, and `intervalWeeks` read back as
  // weekly is the bug legacy #837 was about in the first place.
  const interval = schedule.intervalWeeks ?? 1;
  return interval > 1
    ? `${when}, ${cadenceLabel(interval).toLowerCase()}`
    : when;
}

/**
 * Dates here are date-only facts stored as timestamps, so they are read in the
 * shop timezone rather than the viewer's — otherwise the same schedule shows a
 * different start date depending on where you open it from.
 */
function formatDate(d: Date): string {
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: SCHEDULE_TIME_ZONE,
  });
}

export function StandingScheduleCard({
  schedulesState,
  instructors,
  pendingId = null,
  onAdd,
  onEdit,
  onEnd,
}: StandingScheduleCardProps) {
  const teacherName = (id: string) =>
    instructors.find((i) => i.id === id)?.name ?? 'Unassigned';

  // Only a finished request says anything about what exists. Until then the
  // card must not claim "none", and must not offer to add one: adding before
  // the existing arrangements are known invites a duplicate slot.
  const loaded = schedulesState.status === 'success';
  const pending =
    schedulesState.status === 'idle' || schedulesState.status === 'loading';
  const schedules = loaded ? schedulesState.data : [];

  const active = schedules.filter((s) => s.status === 'active');
  const ended = schedules.filter((s) => s.status === 'ended');

  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 3 }}>
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 2,
          flexWrap: 'wrap',
          mb: active.length > 0 ? 2 : 0,
        }}
      >
        <Stack direction="row" spacing={1} sx={{
          alignItems: 'center'
        }}>
          <EventRepeatIcon color="action" />
          <Typography variant="h6" component="h2">
            Weekly schedule
          </Typography>
        </Stack>
        {/* One weekly time per student: Next lessons plans from the first
            active one, so a second would be silently ignored. Once one exists
            it is changed or ended, not added to. */}
        {active.length === 0 && (
          <Button
            size="small"
            startIcon={<AddIcon />}
            onClick={onAdd}
            disabled={!loaded}
          >
            Set a weekly time
          </Button>
        )}
      </Box>
      {pending && (
        <Stack
          spacing={0.5}
          sx={{ mt: 2 }}
          aria-busy="true"
          aria-label="Loading weekly schedule"
        >
          <Skeleton variant="text" width="55%" height={28} />
          <Skeleton variant="text" width="30%" />
        </Stack>
      )}
      {schedulesState.status === 'error' && (
        <Alert severity="error" sx={{ mt: 2 }}>
          Could not load the weekly schedule: {schedulesState.error}
        </Alert>
      )}
      {loaded && active.length === 0 && (
        <Alert severity="info" sx={{ mt: 2 }}>
          No weekly time yet. It's the student's usual slot: it places them on
          the Students list, and Next lessons proposes dates from it. It books
          nothing on its own. Without it, lessons are added one by one.
        </Alert>
      )}
      <Stack spacing={1.5}>
        {active.map((schedule) => {
          const saving = pendingId === schedule.id;
          return (
            <Box
              key={schedule.id}
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 2,
                flexWrap: 'wrap',
              }}
            >
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body1">
                  <strong>{describeSchedule(schedule)}</strong> ·{' '}
                  {schedule.durationMinutes} min · {teacherName(schedule.teacherId)}
                </Typography>
                <Typography variant="caption" color="textSecondary">
                  Since {formatDate(schedule.startsOn)}
                  {schedule.endsOn && ` · until ${formatDate(schedule.endsOn)}`}
                  {schedule.room && (
                    <>
                      {' · '}
                      <RoomName room={schedule.room} />
                    </>
                  )}
                </Typography>
              </Box>
              <Stack direction="row" spacing={1}>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={
                    saving ? (
                      <CircularProgress size={14} color="inherit" />
                    ) : (
                      <EditIcon fontSize="small" />
                    )
                  }
                  disabled={saving}
                  onClick={() => onEdit(schedule)}
                >
                  {saving ? 'Saving…' : 'Change'}
                </Button>
                <Button
                  size="small"
                  color="warning"
                  disabled={saving}
                  onClick={() => onEnd(schedule)}
                >
                  End
                </Button>
              </Stack>
            </Box>
          );
        })}
      </Stack>
      {active.length > 0 && (
        <Typography
          variant="caption"
          color="textSecondary"
          sx={{ display: 'block', mt: 2 }}
        >
          Changing this changes the dates Next lessons proposes. Lessons already
          booked stay where they are; move or remove those individually.
        </Typography>
      )}
      {ended.length > 0 && (
        <Box sx={{ mt: 2 }}>
          <Typography variant="overline" color="textSecondary">
            Previously
          </Typography>
          <Stack spacing={0.5} sx={{ mt: 0.5 }}>
            {ended.map((schedule) => (
              <Stack
                key={schedule.id}
                direction="row"
                spacing={1}
                sx={{
                  alignItems: 'center'
                }}
              >
                <Chip size="small" label="ended" variant="outlined" />
                <Typography variant="body2" color="textSecondary">
                  {describeSchedule(schedule)} · {schedule.durationMinutes} min
                  {schedule.endsOn && ` · through ${formatDate(schedule.endsOn)}`}
                </Typography>
              </Stack>
            ))}
          </Stack>
        </Box>
      )}
    </Paper>
  );
}
