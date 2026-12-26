'use client';

/**
 * The ⋮ menu beside a lesson, the same on every tab of the student page.
 *
 * What it offers comes from `lessonActions`, so a lesson can be moved, pushed
 * back, cancelled or deleted wherever Katie finds it.
 */
import type { Lesson } from '@maple/ts/domain';
import {
  lessonActions,
  type LessonActionContext,
  type LessonActionHandlers,
} from './lesson-actions';
import { RowActionsMenu } from './RowActionsMenu';

export interface LessonActionsMenuProps {
  lesson: Lesson;
  context: LessonActionContext;
  handlers: LessonActionHandlers;
  /** Names the lesson for screen readers: "More for Tue, Dec 1, 1:30 PM". */
  when: string;
  disabled?: boolean;
}

export function LessonActionsMenu({
  lesson,
  context,
  handlers,
  when,
  disabled,
}: LessonActionsMenuProps) {
  return (
    <RowActionsMenu
      groups={[lessonActions(lesson, context, handlers)]}
      when={when}
      disabled={disabled}
    />
  );
}
