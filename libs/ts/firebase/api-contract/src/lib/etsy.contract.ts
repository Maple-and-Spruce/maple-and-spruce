import type {
  EtsyAuthCallbackRequest,
  EtsyAuthCallbackResponse,
  EtsyAuthUrlRequest,
  EtsyAuthUrlResponse,
  GetEtsyConnectionStatusRequest,
  GetEtsyConnectionStatusResponse,
  ListEtsyListingsRequest,
  ListEtsyListingsResponse,
  PollEtsyOrdersRequest,
  PollEtsyOrdersResponse,
  PushProductToEtsyRequest,
  PushProductToEtsyResponse,
  RefreshEtsyShopIdRequest,
  RefreshEtsyShopIdResponse,
  SyncInventoryToEtsyRequest,
  SyncInventoryToEtsyResponse,
  UpdateEtsyListingRequest,
  UpdateEtsyListingResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** The Etsy shop: connecting it, its listings, and keeping stock and orders in step. */
export const etsyApi = defineApi('etsy', {
  etsyAuthUrl: route<EtsyAuthUrlRequest, EtsyAuthUrlResponse>(),
  etsyAuthCallback: route<EtsyAuthCallbackRequest, EtsyAuthCallbackResponse>(),
  getEtsyConnectionStatus: route<
    GetEtsyConnectionStatusRequest,
    GetEtsyConnectionStatusResponse
  >(),
  refreshEtsyShopId: route<RefreshEtsyShopIdRequest, RefreshEtsyShopIdResponse>(),
  listEtsyListings: route<ListEtsyListingsRequest, ListEtsyListingsResponse>(),
  pushProductToEtsy: route<PushProductToEtsyRequest, PushProductToEtsyResponse>(),
  updateEtsyListing: route<UpdateEtsyListingRequest, UpdateEtsyListingResponse>(),
  syncInventoryToEtsy: route<SyncInventoryToEtsyRequest, SyncInventoryToEtsyResponse>(),
  pollEtsyOrders: route<PollEtsyOrdersRequest, PollEtsyOrdersResponse>(),
});
