import type {
  GetBusinessPaymentConfigRequest,
  GetBusinessPaymentConfigResponse,
  GetGiftCardSettingsRequest,
  GetGiftCardSettingsResponse,
  GetInstrumentsRequest,
  GetInstrumentsResponse,
  GetLessonRatesConfigRequest,
  GetLessonRatesConfigResponse,
  GetPosLessonConfigRequest,
  GetPosLessonConfigResponse,
  SaveInstrumentsRequest,
  SaveInstrumentsResponse,
  UpdateBusinessPaymentConfigRequest,
  UpdateBusinessPaymentConfigResponse,
  UpdateGiftCardSettingsRequest,
  UpdateGiftCardSettingsResponse,
  UpdateLessonRatesConfigRequest,
  UpdateLessonRatesConfigResponse,
  UpdatePosLessonConfigRequest,
  UpdatePosLessonConfigResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Lists and prices the studio edits on the Settings page. */
export const settingsApi = defineApi('settings', {
  getInstruments: route<GetInstrumentsRequest, GetInstrumentsResponse>(),
  saveInstruments: route<SaveInstrumentsRequest, SaveInstrumentsResponse>(),
  getLessonRatesConfig: route<
    GetLessonRatesConfigRequest,
    GetLessonRatesConfigResponse
  >(),
  updateLessonRatesConfig: route<
    UpdateLessonRatesConfigRequest,
    UpdateLessonRatesConfigResponse
  >(),
  getBusinessPaymentConfig: route<
    GetBusinessPaymentConfigRequest,
    GetBusinessPaymentConfigResponse
  >(),
  updateBusinessPaymentConfig: route<
    UpdateBusinessPaymentConfigRequest,
    UpdateBusinessPaymentConfigResponse
  >(),
  getPosLessonConfig: route<GetPosLessonConfigRequest, GetPosLessonConfigResponse>(),
  updatePosLessonConfig: route<
    UpdatePosLessonConfigRequest,
    UpdatePosLessonConfigResponse
  >(),
  getGiftCardSettings: route<GetGiftCardSettingsRequest, GetGiftCardSettingsResponse>(),
  updateGiftCardSettings: route<
    UpdateGiftCardSettingsRequest,
    UpdateGiftCardSettingsResponse
  >(),
});
