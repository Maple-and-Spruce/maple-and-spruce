import type {
  AdminCraftClubSubscriptionActionRequest,
  AdminCraftClubSubscriptionActionResponse,
  CancelCraftClubSubscriptionRequest,
  CancelCraftClubSubscriptionResponse,
  CreateCraftClubSubscriptionRequest,
  CreateCraftClubSubscriptionResponse,
  UpdateCraftClubPaymentMethodRequest,
  UpdateCraftClubPaymentMethodResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** The monthly Craft Club charge in Square. The website also calls three of these, without the contract. */
export const craftClubSubscriptionsApi = defineApi('craftClubSubscriptions', {
  createCraftClubSubscription: route<
    CreateCraftClubSubscriptionRequest,
    CreateCraftClubSubscriptionResponse
  >(),
  cancelCraftClubSubscription: route<
    CancelCraftClubSubscriptionRequest,
    CancelCraftClubSubscriptionResponse
  >(),
  updateCraftClubPaymentMethod: route<
    UpdateCraftClubPaymentMethodRequest,
    UpdateCraftClubPaymentMethodResponse
  >(),
  adminPauseCraftClubSubscription: route<
    AdminCraftClubSubscriptionActionRequest,
    AdminCraftClubSubscriptionActionResponse
  >(),
  adminResumeCraftClubSubscription: route<
    AdminCraftClubSubscriptionActionRequest,
    AdminCraftClubSubscriptionActionResponse
  >(),
  adminCancelCraftClubSubscription: route<
    AdminCraftClubSubscriptionActionRequest,
    AdminCraftClubSubscriptionActionResponse
  >(),
});
