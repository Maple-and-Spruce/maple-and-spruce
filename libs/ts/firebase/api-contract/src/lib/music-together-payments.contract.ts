import type {
  CancelMusicTogetherRegistrationRequest,
  CancelMusicTogetherRegistrationResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Cancelling and refunding a Music Together registration. */
export const musicTogetherPaymentsApi = defineApi('musicTogetherPayments', {
  cancelMusicTogetherRegistration: route<
    CancelMusicTogetherRegistrationRequest,
    CancelMusicTogetherRegistrationResponse
  >(),
});
