/**
 * API Types library
 *
 * Request and response types for Firebase Cloud Functions.
 * These are shared between client and server for type-safe API calls.
 *
 * @example
 * // Client-side usage
 * import { CreateArtistRequest, CreateArtistResponse } from '@maple/ts/firebase/api-types';
 * import { httpsCallable } from 'firebase/functions';
 *
 * const createArtist = httpsCallable<CreateArtistRequest, CreateArtistResponse>(
 *   functions,
 *   'createArtist'
 * );
 * const result = await createArtist({ name: 'John', email: 'john@example.com', ... });
 *
 * @example
 * // Server-side usage
 * import { CreateArtistRequest, CreateArtistResponse } from '@maple/ts/firebase/api-types';
 * import { createAdminFunction } from '@maple/firebase/functions';
 *
 * export const createArtist = createAdminFunction<CreateArtistRequest, CreateArtistResponse>(
 *   async (data, context) => {
 *     // data is typed as CreateArtistRequest
 *     const artist = await ArtistRepository.create(data);
 *     return { artist }; // return type is CreateArtistResponse
 *   }
 * );
 */

// Artist types
export type {
  GetArtistsRequest,
  GetArtistsResponse,
  GetArtistRequest,
  GetArtistResponse,
  CreateArtistRequest,
  CreateArtistResponse,
  UpdateArtistRequest,
  UpdateArtistResponse,
  DeleteArtistRequest,
  DeleteArtistResponse,
  UploadArtistImageRequest,
  UploadArtistImageResponse,
} from './artist.types';

// Category types
export type {
  GetCategoriesRequest,
  GetCategoriesResponse,
  GetCategoryRequest,
  GetCategoryResponse,
  CreateCategoryRequest,
  CreateCategoryResponse,
  UpdateCategoryRequest,
  UpdateCategoryResponse,
  DeleteCategoryRequest,
  DeleteCategoryResponse,
  ReorderCategoriesRequest,
  ReorderCategoriesResponse,
} from './category.types';

// Product types
export type {
  GetProductsRequest,
  GetProductsResponse,
  GetProductRequest,
  GetProductResponse,
  CreateProductRequest,
  CreateProductResponse,
  UpdateProductRequest,
  UpdateProductResponse,
  SyncInventoryToSquareRequest,
  SyncInventoryToSquareResponse,
  MakeProductSellableRequest,
  MakeProductSellableResponse,
  ImportProductsRequest,
  ImportProductsResponse,
  SplitProductRequest,
  SplitProductResponse,
  MakeProductsSellableRequest,
  MakeProductsSellableResponse,
  AssignRegisterCodesRequest,
  AssignRegisterCodesResponse,
  RegisterCodeAssignment,
  DeleteProductRequest,
  DeleteProductResponse,
  UploadProductImageRequest,
  UploadProductImageResponse,
  UploadProductPhotoRequest,
  UploadProductPhotoResponse,
  RemoveProductPhotoRequest,
  RemoveProductPhotoResponse,
  SyncEtsyProductsRequest,
  SyncEtsyProductsResponse,
} from './product.types';

// Sale types
export type {
  GetSalesRequest,
  GetSalesResponse,
  GetSaleRequest,
  GetSaleResponse,
  RecordSaleRequest,
  RecordSaleResponse,
  RecordProductSaleRequest,
  RecordProductSaleResponse,
  SyncEtsySalesRequest,
  SyncEtsySalesResponse,
} from './sale.types';

// Payout types
export type {
  GetPayoutsRequest,
  GetPayoutsResponse,
  GetPayoutRequest,
  GetPayoutResponse,
  GeneratePayoutRequest,
  GeneratePayoutResponse,
  PreviewPayoutRequest,
  PreviewPayoutResponse,
  MarkPayoutPaidRequest,
  MarkPayoutPaidResponse,
  GetArtistPayoutSummaryRequest,
  GetArtistPayoutSummaryResponse,
} from './payout.types';

// Sync Conflict types
export type {
  GetSyncConflictsRequest,
  GetSyncConflictsResponse,
  GetSyncConflictSummaryRequest,
  GetSyncConflictSummaryResponse,
  ResolveSyncConflictRequest,
  ResolveSyncConflictResponse,
  DetectSyncConflictsRequest,
  DetectSyncConflictsResponse,
} from './sync-conflict.types';

// POS Lesson Attribution types (legacy #628)
export type {
  GetPosLessonAttributionsRequest,
  GetPosLessonAttributionsResponse,
  GetPosLessonAttributionSummaryRequest,
  GetPosLessonAttributionSummaryResponse,
  PosLessonResolution,
  ResolvePosLessonAttributionRequest,
  ResolvePosLessonAttributionResponse,
  GetPosLessonConfigRequest,
  GetPosLessonConfigResponse,
  UpdatePosLessonConfigRequest,
  UpdatePosLessonConfigResponse,
} from './pos-lesson-attribution.types';

// Phase 3: Classes & Workshops

// Instructor types
export type {
  GetInstructorsRequest,
  GetInstructorsResponse,
  GetInstructorRequest,
  GetInstructorResponse,
  CreateInstructorRequest,
  CreateInstructorResponse,
  UpdateInstructorRequest,
  UpdateInstructorResponse,
  DeleteInstructorRequest,
  DeleteInstructorResponse,
  UploadInstructorImageRequest,
  UploadInstructorImageResponse,
  GetPublicInstructorsRequest,
  GetPublicInstructorsResponse,
} from './instructor.types';

// Class types
export type {
  GetClassesRequest,
  GetClassesResponse,
  GetClassRequest,
  GetClassResponse,
  CreateClassRequest,
  CreateClassResponse,
  UpdateClassRequest,
  UpdateClassResponse,
  DeleteClassRequest,
  DeleteClassResponse,
  UploadClassImageRequest,
  UploadClassImageResponse,
  UploadClassGalleryImageRequest,
  UploadClassGalleryImageResponse,
  DuplicateClassRequest,
  DuplicateClassResponse,
  GetClassMonthPlansRequest,
  GetClassMonthPlansResponse,
  SetClassMonthPlanRequest,
  SetClassMonthPlanResponse,
  GetPublicClassRequest,
  GetPublicClassResponse,
} from './class.types';

// Class Category types
export type {
  GetClassCategoriesRequest,
  GetClassCategoriesResponse,
  GetClassCategoryRequest,
  GetClassCategoryResponse,
  CreateClassCategoryRequest,
  CreateClassCategoryResponse,
  UpdateClassCategoryRequest,
  UpdateClassCategoryResponse,
  DeleteClassCategoryRequest,
  DeleteClassCategoryResponse,
  ReorderClassCategoriesRequest,
  ReorderClassCategoriesResponse,
  UploadCategoryGalleryImageRequest,
  UploadCategoryGalleryImageResponse,
} from './class-category.types';

// Class Waitlist (public widget endpoint + admin roster read)
export type {
  AddToClassWaitlistRequest,
  AddToClassWaitlistResponse,
  GetClassWaitlistRequest,
  GetClassWaitlistResponse,
  GetClassWaitlistCountsRequest,
  GetClassWaitlistCountsResponse,
  GetWaitlistFollowUpsRequest,
  GetWaitlistFollowUpsResponse,
  SendWaitlistFollowUpRequest,
  SendWaitlistFollowUpResponse,
  OptOutOfWaitlistEmailsRequest,
  OptOutOfWaitlistEmailsResponse,
} from './class-waitlist.types';

// Phase 3c: Discount types
export type {
  GetDiscountsRequest,
  GetDiscountsResponse,
  CreateDiscountRequest,
  CreateDiscountResponse,
  UpdateDiscountRequest,
  UpdateDiscountResponse,
  DeleteDiscountRequest,
  DeleteDiscountResponse,
  LookupDiscountRequest,
  LookupDiscountResponse,
} from './discount.types';

// Auth types
export type {
  UserRole,
  GetMyRolesRequest,
  GetMyRolesResponse,
} from './auth.types';

// User & role administration
export type {
  GetUsersRequest,
  GetUsersResponse,
  GrantAdminRoleRequest,
  GrantAdminRoleResponse,
  RevokeAdminRoleRequest,
  RevokeAdminRoleResponse,
  GrantRoleRequest,
  GrantRoleResponse,
  RevokeRoleRequest,
  RevokeRoleResponse,
} from './user.types';

// Phase 4.5: Calendar Event types
export type {
  GetCalendarEventsRequest,
  GetCalendarEventsResponse,
  GetCalendarEventRequest,
  GetCalendarEventResponse,
  CreateCalendarEventRequest,
  CreateCalendarEventResponse,
  UpdateCalendarEventRequest,
  UpdateCalendarEventResponse,
  DeleteCalendarEventRequest,
  DeleteCalendarEventResponse,
  GetRoomScheduleRequest,
  GetRoomScheduleResponse,
  GetRoomsRequest,
  GetRoomsResponse,
  CreateRoomRequest,
  CreateRoomResponse,
  UpdateRoomRequest,
  UpdateRoomResponse,
} from './calendar-event.types';

// Meta ad-attribution payload (shared by class + Music Together checkout)
export type { MetaAttributionPayload } from './meta-attribution.types';
export type {
  JoinNewsletterRequest,
  JoinNewsletterResponse,
  GetRecentNewsRequest,
  GetRecentNewsResponse,
  NewsItem,
} from './newsletter.types';

// Google Analytics ids for the server-side GA4 `purchase` (class checkout)
export type { GaAttributionPayload } from './ga-attribution.types';

// Phase 3c: Registration types
export type {
  GetRegistrationsRequest,
  GetRegistrationsResponse,
  GetRegistrationRequest,
  GetRegistrationResponse,
  UpdateRegistrationRequest,
  UpdateRegistrationResponse,
  CancelRegistrationRequest,
  CancelRegistrationResponse,
  GetRegistrationMoveTargetsRequest,
  GetRegistrationMoveTargetsResponse,
  RegistrationMoveTarget,
  MoveRegistrationRequest,
  MoveRegistrationResponse,
  CalculateRegistrationCostRequest,
  CalculateRegistrationCostResponse,
  CreateRegistrationRequest,
  CreateRegistrationResponse,
  CreateRegistrationCheckoutLinkRequest,
  CreateRegistrationCheckoutLinkResponse,
  RegistrationGiftInput,
  GetGiftSeatRequest,
  GetGiftSeatResponse,
  GetRegistrationStatusRequest,
  GetRegistrationStatusResponse,
  LookupRegistrationForCancellationRequest,
  LookupRegistrationForCancellationResponse,
  CancelOwnRegistrationRequest,
  CancelOwnRegistrationResponse,
  RequestRegistrationCancellationRequest,
  RequestRegistrationCancellationResponse,
} from './registration.types';

// Phase 4: Music Lessons - Student types
export type {
  GetStudentsRequest,
  GetStudentsResponse,
  GetStudentRequest,
  GetStudentResponse,
  CreateStudentRequest,
  CreateStudentResponse,
  UpdateStudentRequest,
  UpdateStudentResponse,
  DeleteStudentRequest,
  DeleteStudentResponse,
} from './student.types';

// Phase 4: Music Lessons - Lesson types
export type {
  GetLessonsRequest,
  GetLessonsResponse,
  CreateLessonRequest,
  CreateLessonResponse,
  CreateLessonSeriesRequest,
  CreateLessonSeriesResponse,
  UpdateLessonRequest,
  UpdateLessonResponse,
  DeleteLessonRequest,
  DeleteLessonResponse,
  RescheduleLessonWithCreditRequest,
  RescheduleLessonWithCreditResponse,
  CarriedLessonCoverage,
  PushLessonsBackRequest,
  PushLessonsBackResponse,
} from './lesson.types';

// Phase 4: Music Lessons - Lesson blocks (legacy #686)
export type {
  GetLessonBlocksRequest,
  GetLessonBlocksResponse,
  CreateLessonBlockRequest,
  CreateLessonBlockResponse,
  UpdateLessonBlockRequest,
  UpdateLessonBlockResponse,
  DeleteLessonBlockRequest,
  DeleteLessonBlockResponse,
} from './lesson-block.types';

// Phase 4: Music Lessons - Invoice types (private-pay)
export type {
  GetInvoicesRequest,
  GetInvoicesResponse,
  CreateInvoiceRequest,
  CreateInvoiceResponse,
  UpdateInvoiceRequest,
  UpdateInvoiceResponse,
  RecordInvoicePaymentRequest,
  RecordInvoicePaymentResponse,
  DeleteInvoiceRequest,
  DeleteInvoiceResponse,
} from './invoice.types';

// Phase 4: Music Lessons - Lesson rates config (legacy #629)
export type {
  GetLessonRatesConfigRequest,
  GetLessonRatesConfigResponse,
  UpdateLessonRatesConfigRequest,
  UpdateLessonRatesConfigResponse,
} from './lesson-rates-config.types';

// Phase 4: Music Lessons - Teacher My Day + business payment config (legacy #631)
export type {
  MyDayLessonInvoice,
  MyDayLesson,
  GetMyDayLessonsRequest,
  GetMyDayLessonsResponse,
} from './my-day.types';

// Admin Home dashboard: every teacher's lessons for a day (#235)
export type {
  StudioDayPayment,
  StudioDayLesson,
  GetStudioDayRequest,
  GetStudioDayResponse,
} from './studio-day.types';

// Admin Home dashboard: Square sales by period (#235)
export type {
  GetSalesSummaryRequest,
  GetSalesSummaryResponse,
} from './sales-summary.types';

// Admin Home dashboard: the studio-wide inbox and "Mark done" (#235)
export type {
  GetInboxRequest,
  GetInboxResponse,
  DismissInboxItemRequest,
  DismissInboxItemResponse,
  RestoreInboxItemRequest,
  RestoreInboxItemResponse,
} from './inbox.types';

// Phase 4: Music Lessons - Teacher My Week schedule (#60/#684)
export type {
  MyWeekOwnership,
  MyWeekCadence,
  MyWeekBlock,
  MyWeekOtherBlock,
  MyWeekCommitment,
  MyWeekStandingSlot,
  GetMyWeekRequest,
  GetMyWeekResponse,
} from './my-week.types';
export type {
  GetBusinessPaymentConfigRequest,
  GetBusinessPaymentConfigResponse,
  UpdateBusinessPaymentConfigRequest,
  UpdateBusinessPaymentConfigResponse,
} from './business-payment-config.types';

// Phase 4: Music Lessons - Teacher payout aggregation
export type {
  GetTeacherPayoutsRequest,
  GetTeacherPayoutsResponse,
} from './teacher-payout.types';

// Class-instructor payouts (payouts router)
export type {
  ClassInstructorPayoutPreview,
  PreviewClassInstructorPayoutsRequest,
  PreviewClassInstructorPayoutsResponse,
  GenerateClassInstructorStatementRequest,
  GenerateClassInstructorStatementResponse,
  GetClassInstructorStatementsRequest,
  GetClassInstructorStatementsResponse,
  GetClassInstructorStatementRequest,
  GetClassInstructorStatementResponse,
  MarkClassInstructorStatementPaidRequest,
  MarkClassInstructorStatementPaidResponse,
  RecordClassInstructorPaymentRequest,
  RecordClassInstructorPaymentResponse,
  VoidClassInstructorStatementRequest,
  VoidClassInstructorStatementResponse,
} from './class-instructor-payout.types';

// Calendar Embed Config types
export type {
  GetCalendarEmbedConfigRequest,
  GetCalendarEmbedConfigResponse,
  UpdateCalendarEmbedConfigRequest,
  UpdateCalendarEmbedConfigResponse,
  AddCalendarEmbedSourceRequest,
  AddCalendarEmbedSourceResponse,
  RemoveCalendarEmbedSourceRequest,
  RemoveCalendarEmbedSourceResponse,
} from './calendar-embed-config.types';

// Phase 5: Etsy OAuth types
export type {
  EtsyAuthUrlRequest,
  EtsyAuthUrlResponse,
  EtsyAuthCallbackRequest,
  EtsyAuthCallbackResponse,
  GetEtsyConnectionStatusRequest,
  GetEtsyConnectionStatusResponse,
  RefreshEtsyShopIdRequest,
  RefreshEtsyShopIdResponse,
} from './etsy.types';

// Etsy Template types
export type {
  GetEtsyTemplatesRequest,
  GetEtsyTemplatesResponse,
  ListEtsyTemplatesRequest,
  ListEtsyTemplatesResponse,
  SaveEtsyCategoryTemplateRequest,
  SaveEtsyCategoryTemplateResponse,
  SaveEtsyArtistTemplateRequest,
  SaveEtsyArtistTemplateResponse,
} from './etsy-template.types';

// Agreements & Waivers
export type {
  GetAgreementTemplatesRequest,
  GetAgreementTemplatesResponse,
  GetAgreementTemplateRequest,
  GetAgreementTemplateResponse,
  CreateAgreementTemplateRequest,
  CreateAgreementTemplateResponse,
  UpdateAgreementTemplateRequest,
  UpdateAgreementTemplateResponse,
  DeleteAgreementTemplateRequest,
  DeleteAgreementTemplateResponse,
  GetAgreementRequestsRequest,
  GetAgreementRequestsResponse,
  SendAgreementRequestRequest,
  SendAgreementRequestResponse,
  ResendAgreementRequestRequest,
  ResendAgreementRequestResponse,
  GetSignedAgreementsRequest,
  GetSignedAgreementsResponse,
  GetSignedAgreementRequest,
  GetSignedAgreementResponse,
  GetAgreementForSigningRequest,
  GetAgreementForSigningResponse,
  SubmitSignedAgreementRequest,
  SubmitSignedAgreementResponse,
  GetRequiredAgreementsForClassRequest,
  GetRequiredAgreementsForClassResponse,
  InlineAgreementSigningData,
} from './agreement.types';

// Etsy Import types (read-only pull from Etsy into our catalog)
export type {
  ListEtsyListingsRequest,
  ListEtsyListingsResponse,
  EtsyListingWithSyncInfo,
  ImportEtsyListingInput,
  ImportEtsyListingsRequest,
  ImportEtsyListingsResponse,
  ImportEtsyListingResult,
} from './etsy-import.types';

// Etsy Push types (push products from our catalog to Etsy)
export type {
  PushProductToEtsyRequest,
  PushProductToEtsyResponse,
  UpdateEtsyListingRequest,
  UpdateEtsyListingResponse,
  SyncInventoryToEtsyRequest,
  SyncInventoryToEtsyResponse,
  PollEtsyOrdersRequest,
  PollEtsyOrdersResponse,
} from './etsy-push.types';

// Craft Club (recurring studio-access membership)
export type {
  GetCraftClubMembersRequest,
  GetCraftClubMembersResponse,
  ApproveCraftClubMemberRequest,
  ApproveCraftClubMemberResponse,
  UpdateCraftClubMemberRequest,
  UpdateCraftClubMemberResponse,
  CraftClubEligibilityStatus,
  CheckCraftClubEligibilityRequest,
  CheckCraftClubEligibilityResponse,
  CreateCraftClubSubscriptionRequest,
  CreateCraftClubSubscriptionResponse,
  RequestCraftClubAccessRequest,
  RequestCraftClubAccessResponse,
  RequestCraftClubManageLinkRequest,
  RequestCraftClubManageLinkResponse,
  StartCraftClubSessionRequest,
  StartCraftClubSessionResponse,
  GetCraftClubSubscriptionRequest,
  GetCraftClubSubscriptionResponse,
  CancelCraftClubSubscriptionRequest,
  CancelCraftClubSubscriptionResponse,
  UpdateCraftClubPaymentMethodRequest,
  UpdateCraftClubPaymentMethodResponse,
  AdminCraftClubSubscriptionActionRequest,
  AdminCraftClubSubscriptionActionResponse,
} from './craft-club.types';

export type {
  GetMusicTogetherSemestersRequest,
  GetMusicTogetherSemestersResponse,
  CreateMusicTogetherSemesterRequest,
  CreateMusicTogetherSemesterResponse,
  UpdateMusicTogetherSemesterRequest,
  UpdateMusicTogetherSemesterResponse,
  GetMusicTogetherSectionsRequest,
  GetMusicTogetherSectionsResponse,
  MusicTogetherSectionCounts,
  CreateMusicTogetherSectionRequest,
  CreateMusicTogetherSectionResponse,
  UpdateMusicTogetherSectionRequest,
  UpdateMusicTogetherSectionResponse,
  DuplicateMusicTogetherSectionRequest,
  DuplicateMusicTogetherSectionResponse,
  GetMusicTogetherRosterRequest,
  GetMusicTogetherRosterResponse,
  MusicTogetherRosterEntry,
  GetPublicMusicTogetherSectionRequest,
  GetPublicMusicTogetherSectionResponse,
  PublicMusicTogetherSection,
  MusicTogetherChildPayload,
  CreateMusicTogetherRegistrationRequest,
  CreateMusicTogetherRegistrationResponse,
  ChargeMusicTogetherInstallmentsRequest,
  MusicTogetherDueChargePreview,
  MusicTogetherInstallmentChargeResult,
  CancelMusicTogetherRegistrationRequest,
  CancelMusicTogetherRegistrationResponse,
  AddToMusicTogetherWaitlistRequest,
  AddToMusicTogetherWaitlistResponse,
  AddMusicTogetherDemoRsvpRequest,
  AddMusicTogetherDemoRsvpResponse,
  GetMusicTogetherDemoRsvpsRequest,
  GetMusicTogetherDemoRsvpsResponse,
  MusicTogetherDemoRsvpGroup,
  GetMusicTogetherDemosRequest,
  GetMusicTogetherDemosResponse,
  MusicTogetherDemoCounts,
  CreateMusicTogetherDemoRequest,
  CreateMusicTogetherDemoResponse,
  UpdateMusicTogetherDemoRequest,
  UpdateMusicTogetherDemoResponse,
  DeleteMusicTogetherDemoRequest,
  DeleteMusicTogetherDemoResponse,
  GetPublicMusicTogetherDemosRequest,
  GetPublicMusicTogetherDemosResponse,
  PublicMusicTogetherDemo,
  MusicTogetherDemo,
  CreateMusicTogetherDemoInput,
  UpdateMusicTogetherDemoInput,
  MusicTogetherDemoRsvp,
  MusicTogetherDemoRsvpStatus,
  RequestMusicTogetherManageLinkRequest,
  RequestMusicTogetherManageLinkResponse,
  MusicTogetherManageInstallment,
  MusicTogetherManageView,
  StartMusicTogetherManageSessionRequest,
  StartMusicTogetherManageSessionResponse,
  UpdateMusicTogetherPaymentMethodRequest,
  UpdateMusicTogetherPaymentMethodResponse,
  GetPublicMusicTogetherSectionsRequest,
  GetPublicMusicTogetherSectionsResponse,
  PublicMusicTogetherSectionOption,
  AddMusicTogetherInterestRequest,
  AddMusicTogetherInterestResponse,
  GetMusicTogetherInterestRequest,
  GetMusicTogetherInterestResponse,
  WaiveMusicTogetherInstallmentRequest,
  WaiveMusicTogetherInstallmentResponse,
} from './music-together.types';

export type {
  GetLessonInquiriesRequest,
  GetLessonInquiriesResponse,
  UpdateLessonInquiryStatusRequest,
  UpdateLessonInquiryStatusResponse,
} from './lesson-inquiry.types';

export type {
  GetHopeQueueRequest,
  GetHopeQueueResponse,
  HopeOrderWithRoom,
  RecordHopeSubmissionsRequest,
  RecordHopeSubmissionsResponse,
} from './hope-submission.types';
export type {
  GetHopeProductsRequest,
  GetHopeProductsResponse,
  SaveHopeProductRequest,
  SaveHopeProductResponse,
  SaveHopeOrderRequest,
  SaveHopeOrderResponse,
} from './hope-product.types';

export type {
  GetNeedsAttentionRequest,
  GetNeedsAttentionResponse,
} from './needs-attention.types';

export type {
  GetStudentLessonSchedulesRequest,
  GetStudentLessonSchedulesResponse,
  CreateStudentLessonScheduleRequest,
  CreateStudentLessonScheduleResponse,
  UpdateStudentLessonScheduleRequest,
  UpdateStudentLessonScheduleResponse,
  MaterializeLessonSchedulesResult,
} from './student-lesson-schedule.types';

export type {
  GetLessonBillingRequest,
  GetLessonBillingResponse,
  SaveLessonBillingRuleRequest,
  SaveLessonBillingRuleResponse,
  UpdateLessonScheduledChargeRequest,
  UpdateLessonScheduledChargeResponse,
  RunLessonBillingRequest,
  RunLessonBillingResult,
  ChargeLessonsNowRequest,
  ChargeLessonsNowResponse,
} from './lesson-billing.types';

export type {
  GetSquareCardCandidatesRequest,
  GetSquareCardCandidatesResponse,
  UpdateStudentSquareCardRequest,
  UpdateStudentSquareCardResponse,
} from './square-card-link.types';

// Settings router (#161)
export type {
  GetInstrumentsRequest,
  GetInstrumentsResponse,
  SaveInstrumentsRequest,
  SaveInstrumentsResponse,
  GetGiftCardSettingsRequest,
  GetGiftCardSettingsResponse,
  UpdateGiftCardSettingsRequest,
  UpdateGiftCardSettingsResponse,
  GetGiftCardOptionsRequest,
  GetGiftCardOptionsResponse,
} from './settings.types';
export type {
  GetGiftCardsRequest,
  GetGiftCardsResponse,
  GetGiftCardRequest,
  GetGiftCardResponse,
  RevealGiftCardCodeRequest,
  RevealGiftCardCodeResponse,
  MarkClassCertificateRequest,
  MarkClassCertificateResponse,
  IssueGiftCardRequest,
  IssueGiftCardResponse,
  PrintGiftCertificatesRequest,
  PrintGiftCertificatesResponse,
  PrintedCertificateCard,
  GetCertificateBatchRequest,
  GetCertificateBatchResponse,
  PrintableCertificate,
  GetPrintableGiftCardRequest,
  GetPrintableGiftCardResponse,
  // Register sales, finding cards by customer, replacing lost cards (#332)
  GiftCardCustomer,
  GetGiftCardBuyerRequest,
  GetGiftCardBuyerResponse,
  SearchGiftCardsByCustomerRequest,
  SearchGiftCardsByCustomerResponse,
  GiftCardCustomerMatch,
  ReplaceGiftCardRequest,
  ReplaceGiftCardResponse,
  CloseGiftCardRequest,
  CloseGiftCardResponse,
} from './gift-card.types';
// Paying for classes with a gift card (#301)
export type {
  PreviewGiftCardForClassRequest,
  PreviewGiftCardForClassResponse,
} from './gift-card-redemption.types';
export type {
  PurchaseGiftCardRequest,
  PurchaseGiftCardResponse,
  GiftCardPurchaseDetails,
} from './gift-card-purchase.types';
// Staff hours: entered with a PIN, approved into Square timecards
export type {
  GetMyWorkShiftsRequest,
  GetMyWorkShiftsResponse,
  SaveMyWorkShiftRequest,
  SaveMyWorkShiftResponse,
  DeleteMyWorkShiftRequest,
  DeleteMyWorkShiftResponse,
  GetWorkShiftsRequest,
  GetWorkShiftsResponse,
  SaveWorkShiftRequest,
  SaveWorkShiftResponse,
  DeleteWorkShiftRequest,
  DeleteWorkShiftResponse,
  ApproveWorkShiftRequest,
  ApproveWorkShiftResponse,
  GetWorkShiftSettingsRequest,
  GetWorkShiftSettingsResponse,
  SaveWorkShiftSettingsRequest,
  SaveWorkShiftSettingsResponse,
} from './work-shift.types';
