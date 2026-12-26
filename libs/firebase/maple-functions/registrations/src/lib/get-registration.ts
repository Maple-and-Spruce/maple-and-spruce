/**
 * Get Registration
 *
 * Retrieves a single registration by ID.
 * Admin-only endpoint.
 */
import {
  RegistrationActivityRepository,
  RegistrationRepository,
} from '@maple/firebase/database';
import type {
  GetRegistrationRequest,
  GetRegistrationResponse,
} from '@maple/ts/firebase/api-types';

export async function getRegistration(
  data: GetRegistrationRequest
): Promise<GetRegistrationResponse> {
  if (!data.id) {
    throw new Error('Registration ID is required');
  }

  const registration = await RegistrationRepository.findById(data.id);
  if (!registration) {
    throw new Error(`Registration not found: ${data.id}`);
  }

  const activity = await RegistrationActivityRepository.findByRegistrationId(
    registration.id
  );

  return { registration, activity };
}
