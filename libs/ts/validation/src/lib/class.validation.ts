/**
 * Class validation suite
 *
 * Vest validation for class/workshop forms.
 * @see https://vestjs.dev/
 */
import { test, enforce, only } from 'vest';
import { staticSuite } from './static-suite';
import {
  CLASS_FORMATS,
  GALLERY_IMAGE_MAX,
  sessionsOverlap,
  type ClassFormat,
  type CreateClassInput,
} from '@maple/ts/domain';

/**
 * Validate class form data
 *
 * @param data - Partial class data to validate
 * @param field - Optional field to validate (for single-field validation)
 *
 * @example
 * // Full validation
 * const result = classValidation(formData);
 * if (result.isValid()) {
 *   // Submit form
 * }
 */
export const classValidation = staticSuite(
  (data: Partial<CreateClassInput>, field?: string | string[]) => {
    only(field);

    // Name validation
    test('name', 'Name is required', () => {
      enforce(data.name).isNotBlank();
    });

    test('name', 'Name must be at least 3 characters', () => {
      enforce(data.name).longerThanOrEquals(3);
    });

    test('name', 'Name must be less than 100 characters', () => {
      enforce(data.name).shorterThan(100);
    });

    // Description validation
    test('description', 'Description is required', () => {
      enforce(data.description).isNotBlank();
    });

    test('description', 'Description must be at least 20 characters', () => {
      enforce(data.description).longerThanOrEquals(20);
    });

    // Short description validation (optional)
    test('shortDescription', 'Short description must be less than 160 characters', () => {
      if (data.shortDescription) {
        enforce(data.shortDescription).shorterThanOrEquals(160);
      }
    });

    // Sessions validation — at least one session, all in the future
    test('sessions', 'At least one class date is required', () => {
      enforce(data.sessions).isArray();
      enforce(data.sessions?.length ?? 0).greaterThanOrEquals(1);
    });

    test('sessions', 'All class dates must be scheduled in the future', () => {
      if (Array.isArray(data.sessions) && data.sessions.length > 0) {
        const now = Date.now();
        const allFuture = data.sessions.every((s) => {
          const d = s.dateTime instanceof Date ? s.dateTime : new Date(s.dateTime);
          return d.getTime() > now;
        });
        enforce(allFuture).isTruthy();
      }
    });

    // Format (optional; missing = seats)
    test('format', 'Format must be valid', () => {
      if (data.format !== undefined) {
        enforce(data.format).inside(CLASS_FORMATS as ClassFormat[]);
      }
    });

    // Private hours each hold the room for one group, so two of them can't
    // run at the same time.
    test('sessions', 'Start times must be at least one session length apart', () => {
      if (
        data.format === 'privateHours' &&
        Array.isArray(data.sessions) &&
        typeof data.durationMinutes === 'number'
      ) {
        enforce(sessionsOverlap(data.sessions, data.durationMinutes)).isFalsy();
      }
    });

    // Registration cutoff validation (optional)
    test(
      'registrationClosesAt',
      'Registration close must be before the first class session',
      () => {
        if (
          data.registrationClosesAt &&
          Array.isArray(data.sessions) &&
          data.sessions.length > 0
        ) {
          const cutoff =
            data.registrationClosesAt instanceof Date
              ? data.registrationClosesAt
              : new Date(data.registrationClosesAt);
          const firstSessionMs = Math.min(
            ...data.sessions.map((s) =>
              (s.dateTime instanceof Date ? s.dateTime : new Date(s.dateTime)).getTime()
            )
          );
          enforce(cutoff.getTime()).lessThanOrEquals(firstSessionMs);
        }
      }
    );

    test(
      'registrationClosesAt',
      'Registration close must be in the future',
      () => {
        if (data.registrationClosesAt) {
          const cutoff =
            data.registrationClosesAt instanceof Date
              ? data.registrationClosesAt
              : new Date(data.registrationClosesAt);
          enforce(cutoff.getTime()).greaterThan(Date.now());
        }
      }
    );

    // Duration validation
    test('durationMinutes', 'Duration is required', () => {
      enforce(data.durationMinutes).isNotNullish();
    });

    test('durationMinutes', 'Duration must be at least 30 minutes', () => {
      if (data.durationMinutes !== undefined) {
        enforce(data.durationMinutes).greaterThanOrEquals(30);
      }
    });

    test('durationMinutes', 'Duration must be less than 480 minutes (8 hours)', () => {
      if (data.durationMinutes !== undefined) {
        enforce(data.durationMinutes).lessThanOrEquals(480);
      }
    });

    // Capacity validation
    test('capacity', 'Capacity is required', () => {
      enforce(data.capacity).isNotNullish();
    });

    test('capacity', 'Capacity must be at least 1', () => {
      if (data.capacity !== undefined) {
        enforce(data.capacity).greaterThanOrEquals(1);
      }
    });

    test('capacity', 'Capacity must be less than 50', () => {
      if (data.capacity !== undefined) {
        enforce(data.capacity).lessThanOrEquals(50);
      }
    });

    // Price validation
    test('priceCents', 'Price is required', () => {
      enforce(data.priceCents).isNotNullish();
    });

    test('priceCents', 'Price must be at least $0', () => {
      if (data.priceCents !== undefined) {
        enforce(data.priceCents).greaterThanOrEquals(0);
      }
    });

    test('priceCents', 'Price cannot exceed $10,000', () => {
      if (data.priceCents !== undefined) {
        enforce(data.priceCents).lessThanOrEquals(1000000);
      }
    });

    // Skill level validation
    test('skillLevel', 'Skill level is required', () => {
      enforce(data.skillLevel).isNotBlank();
    });

    test('skillLevel', 'Skill level must be valid', () => {
      if (data.skillLevel) {
        enforce(data.skillLevel).inside([
          'beginner',
          'intermediate',
          'advanced',
          'all-levels',
        ]);
      }
    });

    // Status validation
    test('status', 'Status is required', () => {
      enforce(data.status).isNotBlank();
    });

    test('status', 'Status must be valid', () => {
      if (data.status) {
        enforce(data.status).inside([
          'draft',
          'published',
          'cancelled',
          'completed',
        ]);
      }
    });

    // Instructor validation (required when published)
    test('instructorId', 'Instructor is required for published classes', () => {
      if (data.status === 'published') {
        enforce(data.instructorId).isNotBlank();
      }
    });

    // Room validation (optional, but not blank when set).
    // Whether the room exists is the server's check: `assertRoomCanBeBooked`.
    test('room', 'Room must be valid', () => {
      if (data.room !== undefined && data.room !== null) {
        enforce(data.room).isNotBlank();
      }
    });

    // Minimum age validation (optional)
    test('minimumAge', 'Minimum age must be between 0 and 100', () => {
      if (data.minimumAge !== undefined && data.minimumAge !== null) {
        enforce(data.minimumAge).greaterThanOrEquals(0);
        enforce(data.minimumAge).lessThanOrEquals(100);
      }
    });

    // Minimum enrollment (optional). A whole number of seats, at least 1, and
    // no more than capacity: a minimum the class can never reach would alert
    // staff about every run of it.
    test('minimumEnrollment', 'Minimum enrollment must be a whole number', () => {
      if (data.minimumEnrollment !== undefined && data.minimumEnrollment !== null) {
        enforce(Number.isInteger(data.minimumEnrollment)).isTruthy();
      }
    });

    test('minimumEnrollment', 'Minimum enrollment must be at least 1', () => {
      if (data.minimumEnrollment !== undefined && data.minimumEnrollment !== null) {
        enforce(data.minimumEnrollment).greaterThanOrEquals(1);
      }
    });

    test('minimumEnrollment', 'Minimum enrollment cannot exceed capacity', () => {
      if (
        data.minimumEnrollment !== undefined &&
        data.minimumEnrollment !== null &&
        typeof data.capacity === 'number'
      ) {
        enforce(data.minimumEnrollment).lessThanOrEquals(data.capacity);
      }
    });

    // Materials included validation (optional)
    test('materialsIncluded', 'Materials included must be less than 500 characters', () => {
      if (data.materialsIncluded) {
        enforce(data.materialsIncluded).shorterThanOrEquals(500);
      }
    });

    // What to bring validation (optional)
    test('whatToBring', 'What to bring must be less than 500 characters', () => {
      if (data.whatToBring) {
        enforce(data.whatToBring).shorterThanOrEquals(500);
      }
    });

    // Referral discount validation (optional). When set, both inner fields
    // must be in valid ranges. We test under the parent key so the form can
    // surface a single error message regardless of which inner field is bad.
    test(
      'referralDiscount',
      'Referral percent must be between 1 and 100',
      () => {
        if (data.referralDiscount) {
          enforce(data.referralDiscount.percent).greaterThanOrEquals(1);
          enforce(data.referralDiscount.percent).lessThanOrEquals(100);
        }
      }
    );

    test(
      'referralDiscount',
      'Code expiry must be between 1 and 365 days',
      () => {
        if (data.referralDiscount) {
          enforce(data.referralDiscount.expiresAfterDays).greaterThanOrEquals(1);
          enforce(data.referralDiscount.expiresAfterDays).lessThanOrEquals(365);
        }
      }
    );

    // Gallery images validation (optional)
    test(
      'galleryImages',
      `Gallery is limited to ${GALLERY_IMAGE_MAX} images`,
      () => {
        if (Array.isArray(data.galleryImages)) {
          enforce(data.galleryImages.length).lessThanOrEquals(GALLERY_IMAGE_MAX);
        }
      }
    );

    test(
      'galleryImages',
      'Every gallery image needs a URL and a description for accessibility',
      () => {
        if (Array.isArray(data.galleryImages)) {
          const allValid = data.galleryImages.every(
            (img) =>
              typeof img?.url === 'string' &&
              img.url.trim().length > 0 &&
              typeof img?.alt === 'string' &&
              img.alt.trim().length > 0
          );
          enforce(allValid).isTruthy();
        }
      }
    );
  }
);
