import type {
  CancelOwnRegistrationRequest,
  CancelOwnRegistrationResponse,
  CancelRegistrationRequest,
  CancelRegistrationResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Cancelling and refunding a class registration. */
export const registrationPaymentsApi = defineApi('registrationPayments', {
  cancelRegistration: route<CancelRegistrationRequest, CancelRegistrationResponse>(),
  cancelOwnRegistration: route<CancelOwnRegistrationRequest, CancelOwnRegistrationResponse>(),
});
