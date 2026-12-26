// Square utility and constants
export {
  Square,
  SQUARE_SECRET_NAMES,
  SQUARE_STRING_NAMES,
  MT_SQUARE_SECRET_NAMES,
  MT_SQUARE_STRING_NAMES,
  DEFAULT_SQUARE_KEYS,
  MT_SQUARE_KEYS,
  type SquareSecrets,
  type SquareStrings,
  type SquareParamKeys,
} from './lib/square.utility';

// Catalog service
export {
  CatalogService,
  type CatalogVariationInput,
  type CreateCatalogItemInput,
  type CreateCatalogItemResult,
  type CreateClassCatalogItemInput,
  type CreateClassCatalogItemResult,
  type UpdateCatalogItemInput,
  type UpdateCatalogItemResult,
  type UpdateCatalogVariationInput,
  type UploadCatalogImageInput,
  type UploadCatalogImageResult,
} from './lib/catalog.service';

// Inventory service
export {
  InventoryService,
  type SetInventoryInput,
  type AdjustInventoryInput,
  type InventoryCountResult,
} from './lib/inventory.service';

// Orders service
export {
  OrdersService,
  type CreateOrderInput,
  type CreateOrderResult,
  type GetOrderResult,
  type GetOrderLineItem,
  type OrderLineItemInput,
  type OrderTaxInput,
  type OrderDiscountInput,
} from './lib/orders.service';

// Payments service
export {
  PaymentsService,
  PaymentError,
  getPaymentErrorMessage,
  isPaymentOutcomeUnknown,
  paymentFailureKind,
  type CreatePaymentInput,
  type CreatePaymentResult,
  type RefundPaymentInput,
  type RefundPaymentResult,
  type GetPaymentResult,
} from './lib/payments.service';

// Invoices service
export {
  InvoicesService,
  type CancelInvoiceOutcome,
  type SendInvoiceInput,
  type SendInvoiceResult,
  type InvoiceCustomerInput,
  type InvoiceLineItemInput,
} from './lib/invoices.service';

// Checkout service (hosted Payment Links — Safari/ITP fallback)
export {
  CheckoutService,
  type CreatePaymentLinkInput,
  type CreatePaymentLinkResult,
} from './lib/checkout.service';

// Cards service (cards on file for subscription billing)
export {
  CardsService,
  type CreateCardOnFileInput,
  type CreateCardOnFileResult,
  type ListedCardOnFile,
} from './lib/cards.service';

// Subscriptions service (recurring Craft Club billing)
export {
  SubscriptionsService,
  type CreateSubscriptionInput,
  type CreateSubscriptionResult,
  type CancelSubscriptionResult,
} from './lib/subscriptions.service';

// Customers service (email-first upsert)
export {
  CustomersService,
  type UpsertCustomerInput,
  type SquareCustomer,
  type FoundSquareCustomer,
} from './lib/customers.service';

// Gift cards service (Square owns every balance, code and history — #295)
export {
  GiftCardsService,
  toGiftCardSummary,
  toGiftCardActivityEntry,
  isGiftCardCodeTakenError,
  type ListGiftCardActivitiesInput,
} from './lib/gift-cards.service';

// Labor service (timecards for approved staff hours)
export {
  LaborService,
  TimecardRefusedError,
  type CreateTimecardInput,
} from './lib/labor.service';
