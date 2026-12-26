// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import {
  act,
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Vitest doesn't auto-cleanup between tests when @testing-library/react is
// loaded indirectly through nested specs in a single workspace run, so renders
// from previous `it` blocks leak DOM into the next test's queries.
afterEach(cleanup);

/**
 * Helper to set an input's value in one shot (avoids per-keystroke
 * simulation with userEvent.type which times out on CI).
 */
function setInputValue(element: HTMLElement, value: string): void {
  fireEvent.change(element, { target: { value } });
}

// Mock all external @maple/* and firebase deps so vitest doesn't need
// to resolve cross-library imports (matches existing test patterns).
vi.mock('firebase/functions', () => ({
  httpsCallable: vi.fn(),
}));

vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: vi.fn(),
}));

// The room picker fetches rooms; its own specs cover it.
vi.mock('@maple/react/rooms', () => ({
  RoomAvailability: () => null,
  RoomSelect: () => null,
}));

vi.mock('@maple/react/ui', () => ({
  ImageUpload: (props: Record<string, unknown>) => (
    <div data-testid="image-upload">{String(props['label'] ?? '')}</div>
  ),
  GalleryEditor: (props: Record<string, unknown>) => (
    <div data-testid="gallery-editor">{String(props['label'] ?? '')}</div>
  ),
}));

import { ClassForm } from './ClassForm';
import type { Class } from '@maple/ts/domain';

// A future date that won't expire during tests
const futureDate = new Date('2099-06-15T14:00:00');

// MUI + DateCalendar/TimePicker + Preact Signals rendering is slow on CI
describe('ClassForm', { timeout: 30_000 }, () => {
  const defaultProps = {
    open: true,
    onClose: vi.fn(),
    onSubmit: vi.fn().mockResolvedValue(undefined),
    defaultDateTime: futureDate,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  /**
   * FAILING (bug F): ClassForm has no re-entrancy guard on submit.
   *
   * `handleSubmit` runs validation and goes straight to `await onSubmit(input)`
   * with no `if (isSubmitting) return`. The only brake is the `disabled` prop
   * on the button — and `isSubmitting` is React state owned by the PARENT
   * (`classes/page.tsx`), set with `setIsSubmitting(true)` *after* the async
   * work has already started. `setState` is batched, so the prop does not
   * reach the button until React re-renders; a second click inside that window
   * reaches `handleSubmit` again and fires a second `createClass`.
   *
   * Class documents get server-generated ids and there is no uniqueness check
   * anywhere in the create path, so a second call is a second class.
   *
   * This is the same bug that was found and fixed for registrations in legacy #286,
   * where the fix was a Preact signal (synchronous, so it both disables the
   * button immediately AND short-circuits the re-entrant call):
   *
   *     const isSubmitting = useSignal(false);
   *     const handleSubmit = useCallback(async () => {
   *       if (isSubmitting.value) return;
   *
   * That fix was never ported here. `ClassForm` already uses signals for
   * `imageUploadState` and `submitError`, so the pattern has local precedent.
   *
   * The `fireEvent` clicks below are load-bearing: unlike `userEvent`, they
   * ignore the `disabled` attribute, so they prove the HANDLER guards itself
   * rather than merely proving the CSS got applied.
   */
  describe('double submit', () => {
    const existingClass = {
      id: 'class-001',
      name: 'Pottery Workshop',
      description:
        'Learn the basics of wheel throwing in this hands-on workshop.',
      sessions: [{ dateTime: futureDate }],
      durationMinutes: 120,
      capacity: 10,
      priceCents: 4500,
      skillLevel: 'beginner',
      status: 'draft',
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
    } as Class;

    it('calls onSubmit once when the save button is clicked repeatedly during a cold start', async () => {
      const user = userEvent.setup();

      // A cold-starting callable: the promise stays pending until we resolve
      // it, which is the window an impatient operator clicks into.
      let resolveSubmit!: () => void;
      const slowSubmit = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveSubmit = () => resolve();
          })
      );

      render(
        <ClassForm
          {...defaultProps}
          onSubmit={slowSubmit}
          classItem={existingClass}
        />
      );

      const updateButton = await screen.findByRole('button', {
        name: 'Update',
      });
      await user.click(updateButton);
      await waitFor(() => expect(slowSubmit).toHaveBeenCalledTimes(1));

      fireEvent.click(updateButton);
      fireEvent.click(updateButton);
      fireEvent.click(updateButton);

      expect(
        slowSubmit,
        'Repeat clicks during the pending save reached the handler again. ' +
          'Each one is a separate createClass/updateClass call, and a create ' +
          'has no server-side idempotency — so this is how one save becomes ' +
          'two class records.'
      ).toHaveBeenCalledTimes(1);

      await act(async () => {
        resolveSubmit();
      });
    });
  });

  describe('validation error display', () => {
    it('shows validation error summary when submitting with empty required fields', async () => {
      const user = userEvent.setup();

      render(<ClassForm {...defaultProps} />);

      const addButton = screen.getByRole('button', { name: 'Add' });
      await user.click(addButton);

      // Should show the error summary alert
      const alerts = screen.getAllByRole('alert');
      const errorAlert = alerts.find((a) =>
        a.textContent?.includes('Please fix the following errors')
      );
      expect(errorAlert).toBeDefined();
      expect(errorAlert!.textContent).toContain('Class Name');

      // onSubmit should NOT have been called
      expect(defaultProps.onSubmit).not.toHaveBeenCalled();
    });

    it('shows inline field errors on individual fields after submit attempt', async () => {
      const user = userEvent.setup();

      render(<ClassForm {...defaultProps} />);

      const addButton = screen.getByRole('button', { name: 'Add' });
      await user.click(addButton);

      // The Class Name input should be marked invalid
      const nameInput = screen.getByRole('textbox', { name: /Class Name/ });
      expect(nameInput).toHaveAttribute('aria-invalid', 'true');
    });

    it('shows instructor error when status is published and no instructor is selected', async () => {
      const user = userEvent.setup();

      render(<ClassForm {...defaultProps} />);

      // Change status to Published via the combobox
      const statusSelect = screen.getByRole('combobox', { name: /Status/ });
      await user.click(statusSelect);
      const publishedOption = screen.getByRole('option', {
        name: 'Published',
      });
      await user.click(publishedOption);

      // Fill in required fields to isolate the instructor error
      setInputValue(
        screen.getByRole('textbox', { name: /Class Name/ }),
        'A Valid Class Name'
      );
      setInputValue(
        screen.getByRole('textbox', { name: /Full Description/ }),
        'This is a detailed description that is at least twenty characters long.'
      );

      // Click Add
      const addButton = screen.getByRole('button', { name: 'Add' });
      await user.click(addButton);

      // Error summary should mention Instructor
      const alerts = screen.getAllByRole('alert');
      const errorAlert = alerts.find((a) =>
        a.textContent?.includes('Please fix the following errors')
      );
      expect(errorAlert).toBeDefined();
      expect(errorAlert!.textContent).toContain('Instructor');
      expect(errorAlert!.textContent).toContain(
        'Instructor is required for published classes'
      );

      // The instructor error should also appear inline
      expect(
        screen.getByText('Instructor is required for published classes')
      ).toBeInTheDocument();

      expect(defaultProps.onSubmit).not.toHaveBeenCalled();
    });

    it('shows instructor dropdown with error even when no instructors are loaded', async () => {
      const user = userEvent.setup();

      // Render WITHOUT instructors prop (empty array is default)
      render(<ClassForm {...defaultProps} />);

      // Change status to Published
      const statusSelect = screen.getByRole('combobox', { name: /Status/ });
      await user.click(statusSelect);
      await user.click(screen.getByRole('option', { name: 'Published' }));

      // Before clicking Add, instructor combobox should not be visible
      expect(
        screen.queryByRole('combobox', { name: /Instructor/ })
      ).not.toBeInTheDocument();

      // Click Add to trigger validation
      await user.click(screen.getByRole('button', { name: 'Add' }));

      // Now instructor field should appear with error
      const instructorSelect = screen.getByRole('combobox', {
        name: /Instructor/,
      });
      expect(instructorSelect).toBeInTheDocument();
    });

    it('shows only sessions error when text fields are valid but no dates selected', async () => {
      const user = userEvent.setup();

      render(
        <ClassForm
          {...defaultProps}
          instructors={[
            {
              id: 'inst-1',
              name: 'Jane Doe',
              email: 'jane@example.com',
              status: 'active' as const,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ]}
        />
      );

      // Fill in text required fields
      setInputValue(
        screen.getByRole('textbox', { name: /Class Name/ }),
        'Pottery Workshop'
      );
      setInputValue(
        screen.getByRole('textbox', { name: /Full Description/ }),
        'Learn the basics of pottery in this hands-on workshop.'
      );

      // Click Add
      const addButton = screen.getByRole('button', { name: 'Add' });
      await user.click(addButton);

      // Should show error about sessions (no calendar dates selected)
      const alerts = screen.queryAllByRole('alert');
      const errorAlert = alerts.find((a) =>
        a.textContent?.includes('Please fix the following errors')
      );
      // The only remaining error should be about class dates
      expect(errorAlert?.textContent).toContain('Class Dates');
    });

    it('clears error summary when errors are fixed', async () => {
      const user = userEvent.setup();

      render(<ClassForm {...defaultProps} />);

      // Submit with empty name to trigger errors
      const addButton = screen.getByRole('button', { name: 'Add' });
      await user.click(addButton);

      // Should show errors
      const errorAlerts = screen
        .getAllByRole('alert')
        .filter((a) =>
          a.textContent?.includes('Please fix the following errors')
        );
      expect(errorAlerts.length).toBeGreaterThan(0);

      // Fix name and description
      setInputValue(
        screen.getByRole('textbox', { name: /Class Name/ }),
        'A Valid Class Name'
      );
      setInputValue(
        screen.getByRole('textbox', { name: /Full Description/ }),
        'This is a detailed description that is at least twenty characters long.'
      );

      // Error summary should update reactively (name error gone)
      const alerts = screen.queryAllByRole('alert');
      const errorAlert = alerts.find((a) =>
        a.textContent?.includes('Class Name')
      );
      expect(errorAlert).toBeUndefined();
    });
  });

  describe('form rendering', () => {
    it('renders all form fields', () => {
      render(<ClassForm {...defaultProps} />);

      // Required fields
      expect(
        screen.getByRole('textbox', { name: /Class Name/ })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('textbox', { name: /Full Description/ })
      ).toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: /Status/ })).toBeInTheDocument();
      expect(
        screen.getByRole('combobox', { name: /Skill Level/ })
      ).toBeInTheDocument();

      // Optional fields
      expect(
        screen.getByRole('textbox', { name: /Short Description/ })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('textbox', { name: /Location/ })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('textbox', { name: /Materials Included/ })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('textbox', { name: /What to Bring/ })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('spinbutton', { name: /Minimum Age/ })
      ).toBeInTheDocument();

      // Buttons
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
    });

    it('renders in edit mode with pre-filled values', () => {
      const classItem = {
        id: 'class-1',
        name: 'Existing Class',
        description: 'A description for an existing class.',
        shortDescription: 'Short desc',
        instructorId: undefined,
        sessions: [{ dateTime: new Date('2099-06-15T14:00:00') }],
        durationMinutes: 90,
        capacity: 15,
        priceCents: 5000,
        skillLevel: 'beginner' as const,
        status: 'draft' as const,
        location: '123 Main St',
        materialsIncluded: 'Clay, tools',
        whatToBring: 'Apron',
        minimumAge: 12,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      render(
        <ClassForm {...defaultProps} classItem={classItem} />
      );

      expect(screen.getByRole('button', { name: 'Update' })).toBeInTheDocument();
      expect(
        screen.getByRole('textbox', { name: /Class Name/ })
      ).toHaveValue('Existing Class');
      expect(
        screen.getByRole('textbox', { name: /Location/ })
      ).toHaveValue('123 Main St');
      expect(
        screen.getByRole('spinbutton', { name: /Minimum Age/ })
      ).toHaveValue(12);
    });

    it('calls onClose when Cancel is clicked', async () => {
      const user = userEvent.setup();

      render(<ClassForm {...defaultProps} />);

      await user.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(defaultProps.onClose).toHaveBeenCalledOnce();
    });

    it('renders category dropdown when categories are provided', () => {
      render(
        <ClassForm
          {...defaultProps}
          categories={[
            {
              id: 'cat-1',
              name: 'Pottery',
              order: 0,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ]}
        />
      );

      expect(
        screen.getByRole('combobox', { name: /Category/ })
      ).toBeInTheDocument();
    });
  });

  describe('locked fields when class has registrations', () => {
    const classWithRegistrants = {
      id: 'class-1',
      name: 'Existing Class',
      description: 'A description for an existing class.',
      shortDescription: 'Short desc',
      instructorId: 'inst-1',
      sessions: [{ dateTime: new Date('2099-06-15T14:00:00') }],
      durationMinutes: 90,
      capacity: 8,
      priceCents: 5000,
      skillLevel: 'beginner' as const,
      status: 'published' as const,
      location: '123 Main St',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const instructorsList = [
      {
        id: 'inst-1',
        name: 'Jane Doe',
        email: 'jane@example.com',
        status: 'active' as const,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    it('shows the locked-fields info banner when registrationCount > 0', () => {
      render(
        <ClassForm
          {...defaultProps}
          classItem={classWithRegistrants}
          instructors={instructorsList}
          registrationCount={3}
        />
      );

      const alerts = screen.getAllByRole('alert');
      const banner = alerts.find((a) =>
        a.textContent?.includes('3 customers have already registered')
      );
      expect(banner).toBeDefined();
      expect(banner!.textContent).toContain(
        'Dates, times, duration, price, instructor, and location are locked'
      );
    });

    it('disables price, location, instructor, and duration when registrationCount > 0', () => {
      render(
        <ClassForm
          {...defaultProps}
          classItem={classWithRegistrants}
          instructors={instructorsList}
          registrationCount={1}
        />
      );

      expect(screen.getByRole('textbox', { name: /Price/ })).toBeDisabled();
      expect(screen.getByRole('textbox', { name: /Location/ })).toBeDisabled();
      expect(
        screen.getByRole('combobox', { name: /Instructor/ })
      ).toHaveAttribute('aria-disabled', 'true');
      expect(
        screen.getByRole('combobox', { name: /Duration/ })
      ).toHaveAttribute('aria-disabled', 'true');
    });

    it('keeps fields editable when registrationCount is 0', () => {
      render(
        <ClassForm
          {...defaultProps}
          classItem={classWithRegistrants}
          instructors={instructorsList}
          registrationCount={0}
        />
      );

      expect(
        screen.queryByText(/customers? (?:have|has) already registered/)
      ).not.toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: /Price/ })).not.toBeDisabled();
      expect(
        screen.getByRole('textbox', { name: /Location/ })
      ).not.toBeDisabled();
    });
  });

  describe('private group hours', () => {
    const hours = [
      new Date('2099-12-05T10:00:00'),
      new Date('2099-12-05T13:00:00'),
      new Date('2099-12-12T10:00:00'),
      new Date('2099-12-12T13:00:00'),
    ];
    const privateHoursClass = {
      id: 'class-ph',
      name: 'Holiday Ornament Party',
      description: 'A private hour for your group to decorate ornaments.',
      format: 'privateHours',
      sessions: hours.map((dateTime) => ({ dateTime })),
      durationMinutes: 60,
      capacity: 12,
      priceCents: 6000,
      skillLevel: 'all-levels',
      status: 'draft',
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
    } as Class;

    it('loads a private-hours class as dates plus shared start times', () => {
      render(<ClassForm {...defaultProps} classItem={privateHoursClass} />);

      expect(
        screen.getByRole('button', { name: 'Private group hours' })
      ).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('spinbutton', { name: /Largest group/ })).toHaveValue(12);
      expect(screen.getByRole('textbox', { name: /Price per group/ })).toHaveValue('60.00');
      expect(screen.queryByRole('spinbutton', { name: /Minimum Enrollment/ })).toBeNull();
      expect(screen.queryByLabelText(/Registration closes/)).toBeNull();

      const times = screen.getByTestId('private-hour-start-times');
      expect(times).toHaveTextContent('10:00 AM');
      expect(times).toHaveTextContent('1:00 PM');
      expect(screen.getByText(/4 bookable hours/)).toBeInTheDocument();
    });

    it('saves the format and every hour as its own session', async () => {
      const user = userEvent.setup();
      const onSubmit = vi.fn().mockResolvedValue(undefined);
      render(
        <ClassForm {...defaultProps} onSubmit={onSubmit} classItem={privateHoursClass} />
      );

      await user.click(screen.getByRole('button', { name: 'Update' }));

      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
      const input = onSubmit.mock.calls[0][0];
      expect(input.format).toBe('privateHours');
      expect(input.sessions.map((s: { dateTime: Date }) => s.dateTime)).toEqual(hours);
      expect(input.minimumEnrollment).toBeNull();
      expect(input.registrationClosesAt).toBeUndefined();
    });

    it('relabels price and capacity when switched to private hours', async () => {
      const user = userEvent.setup();
      const seatsClass = {
        ...privateHoursClass,
        format: undefined,
        sessions: [{ dateTime: futureDate }],
        minimumEnrollment: 4,
      } as Class;
      render(<ClassForm {...defaultProps} classItem={seatsClass} />);

      expect(screen.getByRole('spinbutton', { name: /Capacity/ })).toBeInTheDocument();
      expect(screen.getByRole('spinbutton', { name: /Minimum Enrollment/ })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Private group hours' }));

      expect(screen.getByRole('spinbutton', { name: /Largest group/ })).toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: /Price per group/ })).toBeInTheDocument();
      expect(screen.queryByRole('spinbutton', { name: /Minimum Enrollment/ })).toBeNull();
      expect(
        screen.getByText(/Pick dates and add start times/)
      ).toBeInTheDocument();
    });

    it('locks the format once a class has registrations', () => {
      render(
        <ClassForm {...defaultProps} classItem={privateHoursClass} registrationCount={1} />
      );
      expect(screen.getByRole('button', { name: 'Seats' })).toBeDisabled();
    });

    it('keeps hours editable once a private-hours class has bookings', () => {
      render(
        <ClassForm {...defaultProps} classItem={privateHoursClass} registrationCount={1} />
      );
      expect(screen.getByRole('button', { name: /add start time/i })).toBeInTheDocument();
      expect(screen.getByText(/a booked hour can't be removed/i)).toBeInTheDocument();
      expect(screen.queryByText(/Cancel and re-issue the class/)).toBeNull();
      expect(screen.getByRole('textbox', { name: /Price per group/ })).toBeDisabled();
    });
  });

  describe('starting values when switching format', () => {
    it('gives a new private-hours class one hour, $60 and a group of 12', async () => {
      const user = userEvent.setup();
      render(<ClassForm {...defaultProps} />);

      await user.click(screen.getByRole('button', { name: 'Private group hours' }));

      expect(screen.getByRole('textbox', { name: /Price per group/ })).toHaveValue('60.00');
      expect(screen.getByRole('spinbutton', { name: /Largest group/ })).toHaveValue(12);
      expect(screen.getByRole('combobox', { name: /Duration/ })).toHaveTextContent('1 hour');

      await user.click(screen.getByRole('button', { name: 'Seats' }));
      expect(screen.getByRole('textbox', { name: /^Price/ })).toHaveValue('45.00');
      expect(screen.getByRole('spinbutton', { name: /Capacity/ })).toHaveValue(8);
      expect(screen.getByRole('combobox', { name: /Duration/ })).toHaveTextContent('2 hours');
    });

    it('keeps a value the person already changed', async () => {
      const user = userEvent.setup();
      render(<ClassForm {...defaultProps} />);
      setInputValue(screen.getByRole('textbox', { name: /^Price/ }), '75.00');

      await user.click(screen.getByRole('button', { name: 'Private group hours' }));

      expect(screen.getByRole('textbox', { name: /Price per group/ })).toHaveValue('75.00');
      expect(screen.getByRole('spinbutton', { name: /Largest group/ })).toHaveValue(12);
    });

    it('leaves an existing class as it is', async () => {
      const user = userEvent.setup();
      const existing = {
        id: 'class-seats',
        name: 'Pottery Workshop',
        description: 'Learn the basics of wheel throwing in this hands-on workshop.',
        sessions: [{ dateTime: futureDate }],
        durationMinutes: 120,
        capacity: 8,
        priceCents: 4500,
        skillLevel: 'beginner',
        status: 'draft',
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
      } as Class;
      render(<ClassForm {...defaultProps} classItem={existing} />);

      await user.click(screen.getByRole('button', { name: 'Private group hours' }));

      expect(screen.getByRole('textbox', { name: /Price per group/ })).toHaveValue('45.00');
      expect(screen.getByRole('spinbutton', { name: /Largest group/ })).toHaveValue(8);
    });
  });
});

