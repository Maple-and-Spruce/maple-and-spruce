/**
 * Room validation suite
 *
 * Vest validation for the Rooms page.
 */
import { test, enforce, only } from 'vest';
import { staticSuite } from './static-suite';
import type { CreateRoomInput } from '@maple/ts/domain';

export const roomValidation = staticSuite(
  (data: Partial<CreateRoomInput>, field?: string | string[]) => {
    only(field);

    test('name', 'Name is required', () => {
      enforce(data.name).isNotBlank();
    });

    test('name', 'Name must be at most 60 characters', () => {
      if (data.name) enforce(data.name.trim()).shorterThanOrEquals(60);
    });
  }
);
