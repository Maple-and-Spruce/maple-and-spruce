import type {
  GetHopeProductsRequest,
  GetHopeProductsResponse,
  GetHopeQueueRequest,
  GetHopeQueueResponse,
  RecordHopeSubmissionsRequest,
  RecordHopeSubmissionsResponse,
  SaveHopeOrderRequest,
  SaveHopeOrderResponse,
  SaveHopeProductRequest,
  SaveHopeProductResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** WV Hope Scholarship: EMA products, orders and claims. */
export const hopeApi = defineApi('hope', {
  getHopeProducts: route<GetHopeProductsRequest, GetHopeProductsResponse>(),
  saveHopeProduct: route<SaveHopeProductRequest, SaveHopeProductResponse>(),
  saveHopeOrder: route<SaveHopeOrderRequest, SaveHopeOrderResponse>(),
  getHopeQueue: route<GetHopeQueueRequest, GetHopeQueueResponse>(),
  recordHopeSubmissions: route<
    RecordHopeSubmissionsRequest,
    RecordHopeSubmissionsResponse
  >(),
});
