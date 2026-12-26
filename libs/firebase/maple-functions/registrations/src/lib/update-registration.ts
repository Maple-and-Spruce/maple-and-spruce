/**
 * Update Registration
 *
 * Updates an existing registration (status, notes, etc.).
 * Admin-only endpoint.
 */
import {
  type FunctionContext,
  throwFailedPrecondition,
  throwInvalidArgument,
  throwNotFound,
  throwValidationError,
} from '@maple/firebase/functions';
import {
  RegistrationActivityRepository,
  RegistrationRepository,
} from '@maple/firebase/database';
import { isMovedAway } from '@maple/ts/domain';
import { registrationValidation } from '@maple/ts/validation';
import type {
  UpdateRegistrationRequest,
  UpdateRegistrationResponse,
} from '@maple/ts/firebase/api-types';

export async function updateRegistration(
  data: UpdateRegistrationRequest,
  context: FunctionContext
): Promise<UpdateRegistrationResponse> {
  if (!data.id) {
    throwInvalidArgument('Registration ID is required');
  }

  // The customer's note stays as they wrote it (#326); staff write theirs
  // in staffNotes.
  if ('notes' in data) {
    throwInvalidArgument(
      "A customer's note can't be changed. Add a staff note instead."
    );
  }

  const existing = await RegistrationRepository.findById(data.id);
  if (!existing) {
    throwNotFound('Registration', data.id);
  }

  // Its seat and payment are on the class it was moved to.
  if (data.status && data.status !== existing.status && isMovedAway(existing)) {
    throwFailedPrecondition(
      'This registration was moved to another class. Change that one instead.'
    );
  }

  const fields = Object.keys(data).filter((key) => key !== 'id');
  if (fields.length > 0) {
    const result = registrationValidation(
      // Staff may clear a phone number, even one given for texts.
      {
        ...existing,
        ...data,
        textReminderOptIn: undefined,
        textReviewOptIn: undefined,
      },
      fields
    );
    if (result.hasErrors()) {
      throwValidationError(result.getErrors());
    }
  }

  const registration = await RegistrationRepository.update(data);

  if (data.status && data.status !== existing.status) {
    await RegistrationActivityRepository.record(data.id, {
      type: 'status-changed',
      at: new Date(),
      fromStatus: existing.status,
      toStatus: data.status,
      ...(context.uid && { actorUid: context.uid }),
      ...(context.email && { actorEmail: context.email }),
    });
  }

  return { registration };
}
