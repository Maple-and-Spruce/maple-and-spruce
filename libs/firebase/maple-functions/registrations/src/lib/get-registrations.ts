/**
 * Get Registrations
 *
 * Retrieves registrations with optional filters (classId, status, email).
 * Admin-only endpoint for viewing registration rosters.
 */
import { RegistrationRepository } from '@maple/firebase/database';
import type {
  GetRegistrationsRequest,
  GetRegistrationsResponse,
} from '@maple/ts/firebase/api-types';

export async function getRegistrations(
  data: GetRegistrationsRequest
): Promise<GetRegistrationsResponse> {
  const registrations = await RegistrationRepository.findAll({
    classId: data.classId,
    status: data.status,
    customerEmail: data.customerEmail,
    source: data.source,
  });

  return { registrations };
}
