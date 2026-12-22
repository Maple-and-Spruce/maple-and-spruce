import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { ClassTable } from './ClassTable';
import {
  mockClasses,
  mockClass,
  mockClassDraft,
  mockClassCancelled,
  mockClassCompleted,
  mockClassCategories,
  mockActiveInstructors,
} from '@maple/react/storybook-fixtures';
import type { Class, RequestState } from '@maple/ts/domain';

const meta = {
  component: ClassTable,
  title: 'Classes/ClassTable',
  parameters: { layout: 'padded' },
  args: {
    onEdit: fn(),
    onDelete: fn(),
    onDuplicate: fn(),
    onViewRoster: fn(),
    instructors: mockActiveInstructors,
    categories: mockClassCategories,
  },
} satisfies Meta<typeof ClassTable>;

export default meta;
type Story = StoryObj<typeof ClassTable>;

export const Loading: Story = {
  args: {
    classesState: { status: 'loading' } as RequestState<Class[]>,
  },
};

export const Empty: Story = {
  args: {
    classesState: { status: 'success', data: [] } as RequestState<Class[]>,
  },
};

export const WithData: Story = {
  args: {
    classesState: {
      status: 'success',
      data: mockClasses,
    } as RequestState<Class[]>,
    registrationCounts: new Map([
      [mockClass.id, 3],
      [mockClassCompleted.id, mockClassCompleted.capacity],
    ]),
  },
};

export const FullClassHighlighted: Story = {
  args: {
    classesState: {
      status: 'success',
      data: [mockClass],
    } as RequestState<Class[]>,
    registrationCounts: new Map([[mockClass.id, mockClass.capacity]]),
  },
};

export const MixedStatuses: Story = {
  args: {
    classesState: {
      status: 'success',
      data: [mockClass, mockClassDraft, mockClassCancelled, mockClassCompleted],
    } as RequestState<Class[]>,
  },
};

export const ErrorState: Story = {
  args: {
    classesState: {
      status: 'error',
      error: 'Failed to load classes from the server.',
    } as RequestState<Class[]>,
  },
};

/** Soonest class first. Each row's buttons act on the class in that row. */
export const RowActions: Story = {
  args: {
    classesState: {
      status: 'success',
      data: [mockClassDraft, mockClass],
    } as RequestState<Class[]>,
  },
  play: async ({ canvas, args }) => {
    await expect(canvas.getByRole('columnheader', { name: 'Dates' })).toHaveAttribute(
      'aria-sort',
      'ascending'
    );
    const row = canvas.getByText(mockClassDraft.name).closest('tr') as HTMLElement;
    for (const [button, handler] of [
      ['View Roster', args.onViewRoster],
      ['Edit', args.onEdit],
      ['Copy class', args.onDuplicate],
      ['Delete', args.onDelete],
    ] as const) {
      await userEvent.click(within(row).getByRole('button', { name: button }));
      await expect(handler).toHaveBeenCalledTimes(1);
      await expect(handler).toHaveBeenCalledWith(mockClassDraft);
    }
  },
};

/** A copy in progress cannot be started twice. */
export const Duplicating: Story = {
  args: {
    classesState: { status: 'success', data: [mockClass] } as RequestState<Class[]>,
    duplicatingClassId: mockClass.id,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'Copy class' })).toBeDisabled();
  },
};
