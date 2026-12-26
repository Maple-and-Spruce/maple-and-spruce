'use client';

/**
 * Warns when a lesson being booked overlaps another the same teacher has.
 *
 * The room check refuses two lessons in one room, but a lesson held online or
 * in another room gets past it, so nothing else says the teacher is busy. This
 * only warns: the lesson can still be saved, or booked from Next lessons.
 */
import { Alert, Skeleton, Typography } from '@mui/material';
import { SCHEDULE_TIME_ZONE, overlappingLessons } from '@maple/ts/domain';
import type { Lesson, RequestState, RoomId } from '@maple/ts/domain';
import { useTeacherLessons } from '@maple/react/data/room-schedule';

const MAX_LISTED = 3;

export interface TeacherOverlapProps {
  teacherId: string;
  teacherName?: string;
  /** When the lesson, or each lesson of a series, would start. */
  starts: Date[];
  durationMinutes: number;
  /** The room it would take; null when online. */
  room: RoomId | null;
  /** The lesson being edited, which cannot overlap itself. */
  lessonId?: string;
  studentName?: (studentId: string) => string | undefined;
  /** What the button does, for "You can still…". */
  action?: 'save' | 'book';
}

function time(at: Date): string {
  return at.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: SCHEDULE_TIME_ZONE,
  });
}

function describe(
  lesson: Lesson,
  studentName: TeacherOverlapProps['studentName'],
): string {
  const day = lesson.scheduledAt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: SCHEDULE_TIME_ZONE,
  });
  const end = new Date(
    lesson.scheduledAt.getTime() + lesson.durationMinutes * 60_000,
  );
  const name = studentName?.(lesson.studentId);
  return [
    `${day}, ${time(lesson.scheduledAt)}–${time(end)}`,
    name && ` with ${name}`,
    lesson.virtual && ' (online)',
  ]
    .filter(Boolean)
    .join('');
}

export function TeacherOverlapNotice({
  lessonsState,
  teacherId,
  teacherName = 'This teacher',
  starts,
  durationMinutes,
  room,
  lessonId,
  studentName,
  action = 'save',
}: TeacherOverlapProps & { lessonsState: RequestState<Lesson[]> }) {
  if (lessonsState.status === 'idle') return null;
  if (lessonsState.status === 'loading') {
    return (
      <Skeleton
        variant="text"
        width="60%"
        aria-busy="true"
        aria-label="Checking the teacher's other lessons"
      />
    );
  }
  if (lessonsState.status === 'error') {
    return (
      <Typography variant="caption" color="textSecondary">
        Couldn&apos;t check the teacher&apos;s other lessons.
      </Typography>
    );
  }

  const overlaps = overlappingLessons(
    { teacherId, starts, durationMinutes, room, lessonId },
    lessonsState.data,
  );
  if (overlaps.length === 0) return null;

  const listed = overlaps
    .slice(0, MAX_LISTED)
    .map((lesson) => describe(lesson, studentName))
    .join('; ');
  const more = overlaps.length - MAX_LISTED;
  return (
    <Alert severity="warning" sx={{ py: 0.5 }}>
      {teacherName} already has{' '}
      {overlaps.length === 1 ? 'a lesson' : `${overlaps.length} lessons`} then:{' '}
      {listed}
      {more > 0 && `; and ${more} more`}. You can still {action}.
    </Alert>
  );
}

export function TeacherOverlap(props: TeacherOverlapProps) {
  const { teacherLessonsState } = useTeacherLessons(
    props.teacherId,
    props.starts,
  );
  return <TeacherOverlapNotice {...props} lessonsState={teacherLessonsState} />;
}
