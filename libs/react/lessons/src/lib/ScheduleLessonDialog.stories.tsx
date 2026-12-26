import type { Meta, StoryObj } from '@storybook/react';
import { fn, expect, userEvent, waitFor, within } from 'storybook/test';
import { ScheduleLessonDialog } from './ScheduleLessonDialog';
import {
  mockInstructor,
  mockInstructor2,
  mockInstructorPercentage,
  mockLessonBlock,
  mockLessonBlockOtherTeacher,
  mockLessonBlockTuesday,
} from '@maple/react/storybook-fixtures';

const instructors = [mockInstructor, mockInstructor2, mockInstructorPercentage];
// Exactly one block per selectable teacher (instructor-001 + -002) so the
// dialog auto-selects on open and on a substitute switch.
const blocks = [mockLessonBlock, mockLessonBlockOtherTeacher];

const meta = {
  component: ScheduleLessonDialog,
  title: 'Lessons/ScheduleLessonDialog',
  parameters: { layout: 'centered', a11y: { disable: true } },
  args: {
    onClose: fn(),
    onCreateSingle: fn().mockResolvedValue(undefined),
    onCreateSeries: fn().mockResolvedValue(undefined),
    studentId: 'student-001',
    defaultTeacherId: mockInstructor.id,
    instructors,
    blocks,
    defaultDurationMinutes: 30,
  },
} satisfies Meta<typeof ScheduleLessonDialog>;

const getDialogCanvas = () => within(document.body);

const waitForDialog = async () => {
  const canvas = getDialogCanvas();
  await waitFor(
    () => {
      expect(canvas.getByRole('dialog')).toBeInTheDocument();
      expect(
        canvas.getByRole('button', { name: /single lesson/i }),
      ).toBeInTheDocument();
    },
    { timeout: 3000 },
  );
  return canvas;
};

export default meta;
type Story = StoryObj<typeof ScheduleLessonDialog>;

// ============================================================
// VISUAL STATES
// ============================================================

export const Closed: Story = {
  args: { open: false, isSubmitting: false },
};

export const SingleMode: Story = {
  args: { open: true, isSubmitting: false },
};

export const SeriesMode: Story = {
  args: { open: true, isSubmitting: false },
  play: async () => {
    const canvas = await waitForDialog();
    await userEvent.click(
      canvas.getByRole('button', { name: /recurring series/i }),
    );
    const dialog = within(canvas.getByRole('dialog'));
    await waitFor(() => {
      expect(dialog.getByText(/^Preview \(/i)).toBeInTheDocument();
    });
  },
};

export const Submitting: Story = {
  args: { open: true, isSubmitting: true },
};

// ============================================================
// INTERACTION TESTS
// ============================================================

export const SingleLessonSuccessfulSubmit: Story = {
  args: { open: true, isSubmitting: false },
  play: async ({ args }) => {
    const canvas = await waitForDialog();

    // Single mode is the default. Submit with defaults.
    await userEvent.click(
      canvas.getByRole('button', { name: /schedule lesson/i }),
    );

    await waitFor(() => {
      expect(args.onCreateSingle).toHaveBeenCalledTimes(1);
      expect(args.onCreateSingle).toHaveBeenCalledWith(
        expect.objectContaining({
          studentId: 'student-001',
          teacherId: mockInstructor.id,
          durationMinutes: 30,
          status: 'scheduled',
          // Room selector defaults to Spruce and flows into the payload.
          room: 'spruce',
        }),
      );
    });
  },
};

export const CancelButtonClosesDialog: Story = {
  args: { open: true, isSubmitting: false },
  play: async ({ args }) => {
    const canvas = await waitForDialog();

    await userEvent.click(canvas.getByRole('button', { name: /^cancel$/i }));

    await expect(args.onClose).toHaveBeenCalledTimes(1);
  },
};

export const SwitchToSeriesShowsPreview: Story = {
  args: { open: true, isSubmitting: false },
  play: async () => {
    const canvas = await waitForDialog();

    await userEvent.click(
      canvas.getByRole('button', { name: /recurring series/i }),
    );

    const dialog = within(canvas.getByRole('dialog'));
    await waitFor(() => {
      expect(dialog.getByText(/^Preview \(/i)).toBeInTheDocument();
      // Count defaults to 8 — expect 8 preview rows
      expect(dialog.getByText(/Will create 8 lessons/i)).toBeInTheDocument();
    });
  },
};

export const SkippingPreviewDatesReducesSubmittedCount: Story = {
  args: { open: true, isSubmitting: false },
  play: async ({ args }) => {
    const canvas = await waitForDialog();

    // Switch to series mode
    await userEvent.click(
      canvas.getByRole('button', { name: /recurring series/i }),
    );

    const dialog = within(canvas.getByRole('dialog'));
    await waitFor(() => {
      expect(dialog.getByText(/Will create 8 lessons/i)).toBeInTheDocument();
    });

    // Uncheck the first two preview dates
    const checkboxes = dialog.getAllByRole('checkbox', {
      name: /include /i,
    });
    expect(checkboxes.length).toBe(8);
    await userEvent.click(checkboxes[0]);
    await userEvent.click(checkboxes[1]);

    await waitFor(() => {
      expect(dialog.getByText(/Will create 6 lessons/i)).toBeInTheDocument();
    });

    // Submit — should call createSeries with 6 dates
    await userEvent.click(
      canvas.getByRole('button', { name: /schedule 6 lessons/i }),
    );

    await waitFor(() => {
      expect(args.onCreateSeries).toHaveBeenCalledTimes(1);
      const arg = (args.onCreateSeries as ReturnType<typeof fn>).mock
        .calls[0][0];
      expect(arg.scheduledAts.length).toBe(6);
      expect(arg.studentId).toBe('student-001');
      expect(arg.teacherId).toBe(mockInstructor.id);
      expect(arg.durationMinutes).toBe(30);
    });
  },
};

export const SubstituteTeacherSelection: Story = {
  args: { open: true, isSubmitting: false },
  play: async ({ args }) => {
    const canvas = await waitForDialog();

    // Open teacher dropdown
    const teacherSelect = canvas.getByLabelText(/^teacher$/i);
    await userEvent.click(teacherSelect);

    // Pick the second instructor (non-primary)
    const option = await waitFor(() =>
      canvas.getByRole('option', { name: new RegExp(mockInstructor2.name) }),
    );
    await userEvent.click(option);

    await userEvent.click(
      canvas.getByRole('button', { name: /schedule lesson/i }),
    );

    await waitFor(() => {
      expect(args.onCreateSingle).toHaveBeenCalledWith(
        expect.objectContaining({
          teacherId: mockInstructor2.id,
        }),
      );
    });
  },
};

// ============================================================
// BLOCK-AWARE DEFAULTS (the dialog opens on a time its block accepts)
// ============================================================

/**
 * Saturday 2026-12-05 at noon ET. The dialog used to default to "the next
 * hour", so opened on a Saturday with a Tuesdays-only block it showed a
 * warning that the lesson would be refused.
 */
const SATURDAY_NOON = new Date('2026-12-05T17:00:00Z');

const lastSingleCall = (args: { onCreateSingle?: unknown }) =>
  (args.onCreateSingle as ReturnType<typeof fn>).mock.calls[0][0];

export const OpensOnTheBlocksNextDay: Story = {
  args: {
    open: true,
    isSubmitting: false,
    now: SATURDAY_NOON,
    blocks: [mockLessonBlockTuesday, mockLessonBlockOtherTeacher],
  },
  play: async ({ args }) => {
    const canvas = await waitForDialog();
    const dialog = within(canvas.getByRole('dialog'));

    // Nothing to fix: the default already sits inside the block.
    expect(dialog.queryByText(/this time is outside/i)).not.toBeInTheDocument();
    expect(
      dialog.queryByText(/no block covers this time/i),
    ).not.toBeInTheDocument();

    await userEvent.click(
      canvas.getByRole('button', { name: /schedule lesson/i }),
    );
    await waitFor(() => expect(args.onCreateSingle).toHaveBeenCalledTimes(1));
    const input = lastSingleCall(args);
    // Tuesday Dec 8, at the block's 3:00 PM start.
    expect(input.scheduledAt.toISOString()).toBe('2026-12-08T20:00:00.000Z');
    expect(input.blockId).toBe(mockLessonBlockTuesday.id);
    expect(input.blockStrategy).toBeUndefined();
  },
};

export const KeepsTheStandingTimeAndSkipsBookedDays: Story = {
  args: {
    open: true,
    isSubmitting: false,
    now: SATURDAY_NOON,
    blocks: [mockLessonBlock, mockLessonBlockTuesday],
    // The student's weekly slot is Tuesdays 4:30, and Dec 8 is already booked.
    standingSchedule: {
      teacherId: mockInstructor.id,
      blockId: mockLessonBlockTuesday.id,
      startMinutes: 16 * 60 + 30,
    },
    bookedAt: [new Date('2026-12-08T21:30:00Z')],
  },
  play: async ({ args }) => {
    const canvas = await waitForDialog();
    await userEvent.click(
      canvas.getByRole('button', { name: /schedule lesson/i }),
    );
    await waitFor(() => expect(args.onCreateSingle).toHaveBeenCalledTimes(1));
    const input = lastSingleCall(args);
    // The next free Tuesday at their usual 4:30, not the sooner Sunday block.
    expect(input.scheduledAt.toISOString()).toBe('2026-12-15T21:30:00.000Z');
    expect(input.blockId).toBe(mockLessonBlockTuesday.id);
  },
};

export const PickingABlockMovesTheLesson: Story = {
  args: {
    open: true,
    isSubmitting: false,
    now: SATURDAY_NOON,
    // Two blocks for the teacher: it opens on the sooner Sunday one.
    blocks: [mockLessonBlock, mockLessonBlockTuesday],
  },
  play: async ({ args }) => {
    const canvas = await waitForDialog();

    await userEvent.click(canvas.getByLabelText(/^block$/i));
    await userEvent.click(
      await waitFor(() => canvas.getByRole('option', { name: /tuesday/i })),
    );

    const dialog = within(canvas.getByRole('dialog'));
    expect(dialog.queryByText(/this time is outside/i)).not.toBeInTheDocument();

    await userEvent.click(
      canvas.getByRole('button', { name: /schedule lesson/i }),
    );
    await waitFor(() => expect(args.onCreateSingle).toHaveBeenCalledTimes(1));
    const input = lastSingleCall(args);
    // Sunday 10:00 is outside Tuesday's 3–6 PM window, so it lands at 3:00.
    expect(input.scheduledAt.toISOString()).toBe('2026-12-08T20:00:00.000Z');
    expect(input.blockId).toBe(mockLessonBlockTuesday.id);
  },
};

/**
 * A one-off block from a past date. It is not listed, so this teacher has no
 * block that can take a new lesson.
 */
const pastOneOffBlock = {
  ...mockLessonBlock,
  id: 'block-past-one-off',
  onDate: '2026-11-01',
};

export const OffersAOneOffBlockWhenNothingFits: Story = {
  args: {
    open: true,
    isSubmitting: false,
    now: SATURDAY_NOON,
    blocks: [pastOneOffBlock, mockLessonBlockOtherTeacher],
  },
  play: async ({ args }) => {
    const canvas = await waitForDialog();
    const dialog = within(canvas.getByRole('dialog'));

    // The expired one-off is not offered as a block.
    expect(dialog.queryByLabelText(/^block$/i)).not.toBeInTheDocument();

    // Not a dead end: it says what to do, and offers to make room.
    await waitFor(() =>
      expect(
        dialog.getByText(/no block covers this time/i),
      ).toBeInTheDocument(),
    );

    // Saving before choosing does nothing and says why.
    await userEvent.click(
      canvas.getByRole('button', { name: /schedule lesson/i }),
    );
    expect(args.onCreateSingle).not.toHaveBeenCalled();
    expect(
      dialog.getByText(/choose how to fit it in/i),
    ).toBeInTheDocument();

    await userEvent.click(
      dialog.getByRole('radio', { name: /add a block for this saturday only/i }),
    );
    await userEvent.click(
      canvas.getByRole('button', { name: /schedule lesson/i }),
    );
    await waitFor(() => expect(args.onCreateSingle).toHaveBeenCalledTimes(1));
    const input = lastSingleCall(args);
    expect(input.blockStrategy).toEqual({ mode: 'create' });
    expect(input.blockId).toBe('');
  },
};

/**
 * Typing a date passes through values that are not dates: the day "05" is
 * "0" for one keystroke. The block checks must sit that out rather than
 * format it, which crashed the whole page in production.
 */
export const TypingADateSitsOutHalfTypedValues: Story = {
  args: {
    open: true,
    isSubmitting: false,
    now: SATURDAY_NOON,
    blocks: [mockLessonBlockTuesday, mockLessonBlockOtherTeacher],
  },
  play: async ({ args }) => {
    const canvas = await waitForDialog();
    const dialog = within(canvas.getByRole('dialog'));

    const [month] = dialog.getAllByRole('spinbutton', { name: /month/i });
    await userEvent.click(month);
    await userEvent.keyboard('12052026');
    const [hours] = dialog.getAllByRole('spinbutton', { name: /hours/i });
    await userEvent.click(hours);
    await userEvent.keyboard('1200P');

    // Saturday Dec 5 at noon: outside the Tuesday block, with a way forward.
    await waitFor(() =>
      expect(dialog.getByText(/this time is outside/i)).toBeInTheDocument(),
    );
    await userEvent.click(
      dialog.getByRole('radio', { name: /this saturday only/i }),
    );
    await userEvent.click(
      canvas.getByRole('button', { name: /schedule lesson/i }),
    );
    await waitFor(() => expect(args.onCreateSingle).toHaveBeenCalledTimes(1));
    const input = lastSingleCall(args);
    expect(input.scheduledAt.toISOString()).toBe('2026-12-05T17:00:00.000Z');
    expect(input.blockStrategy).toEqual({ mode: 'create' });
  },
};

export const MoveButtonPutsAnOutsideTimeBackInTheBlock: Story = {
  args: {
    open: true,
    isSubmitting: false,
    now: SATURDAY_NOON,
    blocks: [mockLessonBlockTuesday, mockLessonBlockOtherTeacher],
  },
  play: async ({ args }) => {
    const canvas = await waitForDialog();
    const dialog = within(canvas.getByRole('dialog'));

    // Type Saturday Dec 12, 12:00 PM into the date field, section by section.
    const [month] = dialog.getAllByRole('spinbutton', { name: /month/i });
    await userEvent.click(month);
    await userEvent.keyboard('12122026');
    const [hours] = dialog.getAllByRole('spinbutton', { name: /hours/i });
    await userEvent.click(hours);
    await userEvent.keyboard('1200P');

    const move = await waitFor(() =>
      dialog.getByRole('button', { name: /move to/i }),
    );
    expect(dialog.getByText(/this time is outside/i)).toBeInTheDocument();
    // The calendar would pass over it, but a one-off is still on offer.
    expect(dialog.getByText(/no block covers this time/i)).toBeInTheDocument();

    await userEvent.click(move);
    await waitFor(() =>
      expect(
        dialog.queryByText(/this time is outside/i),
      ).not.toBeInTheDocument(),
    );

    await userEvent.click(
      canvas.getByRole('button', { name: /schedule lesson/i }),
    );
    await waitFor(() => expect(args.onCreateSingle).toHaveBeenCalledTimes(1));
    const input = lastSingleCall(args);
    // Noon is outside 3–6 PM, so Tuesday Dec 15 at the block's start.
    expect(input.scheduledAt.toISOString()).toBe('2026-12-15T20:00:00.000Z');
    expect(input.blockId).toBe(mockLessonBlockTuesday.id);
  },
};

/** Online: any time saves, with no block or room to pick and none sent. */
export const OnlineLessonNeedsNoRoomOrBlock: Story = {
  args: {
    open: true,
    isSubmitting: false,
    now: SATURDAY_NOON,
    // No blocks at all, which an in-person lesson could not be saved with.
    blocks: [],
  },
  play: async ({ args }) => {
    const canvas = await waitForDialog();
    const dialog = within(canvas.getByRole('dialog'));
    await expect(dialog.getByLabelText(/^room/i)).toBeInTheDocument();

    await userEvent.click(dialog.getByRole('switch', { name: 'Online lesson' }));

    await expect(dialog.queryByLabelText(/^room/i)).not.toBeInTheDocument();
    await expect(dialog.queryByText(/no lesson blocks/i)).not.toBeInTheDocument();
    await expect(dialog.queryByText(/no block covers/i)).not.toBeInTheDocument();

    await userEvent.click(
      canvas.getByRole('button', { name: /schedule lesson/i }),
    );
    await waitFor(() => expect(args.onCreateSingle).toHaveBeenCalledTimes(1));
    const input = lastSingleCall(args);
    await expect(input).toMatchObject({ virtual: true, blockId: null });
    await expect(input.room).toBeUndefined();
    await expect(input.blockStrategy).toBeUndefined();
  },
};

/** Lessons go online one at a time, so a series has no switch. */
export const SeriesHasNoOnlineSwitch: Story = {
  args: { open: true, isSubmitting: false },
  play: async ({ args }) => {
    const canvas = await waitForDialog();
    const dialog = within(canvas.getByRole('dialog'));
    await userEvent.click(dialog.getByRole('switch', { name: 'Online lesson' }));
    await userEvent.click(
      canvas.getByRole('button', { name: /recurring series/i }),
    );
    await expect(dialog.queryByRole('switch')).not.toBeInTheDocument();
    await expect(dialog.getByLabelText(/^room/i)).toBeInTheDocument();

    await userEvent.click(canvas.getByRole('button', { name: /schedule 8 lessons/i }));
    await waitFor(() => expect(args.onCreateSeries).toHaveBeenCalledTimes(1));
    await expect(args.onCreateSeries).toHaveBeenCalledWith(
      expect.objectContaining({ room: 'spruce', blockId: mockLessonBlock.id }),
    );
  },
};
