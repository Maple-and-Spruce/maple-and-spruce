import type {
  GetRegistrationRequest,
  GetRegistrationResponse,
  GetRegistrationsRequest,
  GetRegistrationsResponse,
  UpdateRegistrationRequest,
  UpdateRegistrationResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Class registrations, for staff. */
export const registrationsApi = defineApi('registrations', {
  getRegistrations: route<GetRegistrationsRequest, GetRegistrationsResponse>(),
  getRegistration: route<GetRegistrationRequest, GetRegistrationResponse>(),
  updateRegistration: route<UpdateRegistrationRequest, UpdateRegistrationResponse>(),
});
