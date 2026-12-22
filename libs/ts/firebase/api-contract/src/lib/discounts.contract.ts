import type {
  CreateDiscountRequest,
  CreateDiscountResponse,
  DeleteDiscountRequest,
  DeleteDiscountResponse,
  GetDiscountsRequest,
  GetDiscountsResponse,
  UpdateDiscountRequest,
  UpdateDiscountResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** The staff side of discount codes. `lookupDiscount` is on `publicSite`. */
export const discountsApi = defineApi('discounts', {
  getDiscounts: route<GetDiscountsRequest, GetDiscountsResponse>(),
  createDiscount: route<CreateDiscountRequest, CreateDiscountResponse>(),
  updateDiscount: route<UpdateDiscountRequest, UpdateDiscountResponse>(),
  deleteDiscount: route<DeleteDiscountRequest, DeleteDiscountResponse>(),
});
