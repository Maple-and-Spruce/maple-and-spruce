import type {
  GetRegistrationMoveTargetsRequest,
  GetRegistrationMoveTargetsResponse,
  GetRegistrationRequest,
  GetRegistrationResponse,
  GetRegistrationsRequest,
  GetRegistrationsResponse,
  MoveRegistrationRequest,
  MoveRegistrationResponse,
  UpdateRegistrationRequest,
  UpdateRegistrationResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Class registrations, for staff. */
export const registrationsApi = defineApi('registrations', {
  getRegistrations: route<GetRegistrationsRequest, GetRegistrationsResponse>(),
  getRegistration: route<GetRegistrationRequest, GetRegistrationResponse>(),
  updateRegistration: route<UpdateRegistrationRequest, UpdateRegistrationResponse>(),
  getRegistrationMoveTargets: route<
    GetRegistrationMoveTargetsRequest,
    GetRegistrationMoveTargetsResponse
  >(),
  moveRegistration: route<MoveRegistrationRequest, MoveRegistrationResponse>(),
});
