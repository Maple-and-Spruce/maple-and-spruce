export { db, getDb, toDate } from './lib/utilities/database.config';
export {
  toMetaAttributionFields,
  type MetaAttributionInput,
  type MetaAttributionFields,
} from './lib/utilities/meta-attribution.fields';
export { ArtistRepository } from './lib/artist.repository';
export { CategoryRepository } from './lib/category.repository';
export { ProductRepository } from './lib/product.repository';
export {
  SyncConflictRepository,
  type SyncConflictFilters,
} from './lib/sync-conflict.repository';

// Phase 3: Classes & Workshops
export { InstructorRepository } from './lib/instructor.repository';
export { ClassRepository, type ClassFilters } from './lib/class.repository';
export { RoomRepository } from './lib/room.repository';
export { ClassCategoryRepository } from './lib/class-category.repository';

// Phase 3c: Registration & Discounts
export {
  DiscountRepository,
  type DiscountFilters,
} from './lib/discount.repository';
export {
  RegistrationRepository,
  type RegistrationFilters,
} from './lib/registration.repository';
export { RegistrationActivityRepository } from './lib/registration-activity.repository';
export {
  ClassWaitlistRepository,
  emailKey,
} from './lib/class-waitlist.repository';
export { EmailOptOutRepository } from './lib/email-opt-out.repository';
export { GiftCardPurchaseRepository } from './lib/gift-card-purchase.repository';
export { GiftCardSettingsRepository } from './lib/gift-card-settings.repository';

// Phase 4: Music Lessons
export { StudentRepository } from './lib/student.repository';
export { LessonRatesConfigRepository } from './lib/lesson-rates-config.repository';
export { InstrumentsConfigRepository } from './lib/instruments-config.repository';
export { BusinessPaymentConfigRepository } from './lib/business-payment-config.repository';
export { LessonRepository, type LessonFilters } from './lib/lesson.repository';
export { LessonBlockRepository } from './lib/lesson-block.repository';
export { LessonBillingRuleRepository } from './lib/lesson-billing-rule.repository';
export { LessonScheduledChargeRepository } from './lib/lesson-scheduled-charge.repository';
export {
  StudentLessonScheduleRepository,
  type StudentLessonScheduleFilters,
} from './lib/student-lesson-schedule.repository';
export { LessonInquiryRepository } from './lib/lesson-inquiry.repository';
export {
  InboxDismissalRepository,
  inboxDismissalDocId,
} from './lib/inbox-dismissal.repository';
export { ClassMonthPlanRepository } from './lib/class-month-plan.repository';
export { HopeSubmissionRepository } from './lib/hope-submission.repository';
export { HopeProductRepository } from './lib/hope-product.repository';
export { HopeOrderRepository } from './lib/hope-order.repository';
export {
  InvoiceRepository,
  LessonsAlreadyBilledError,
  type InvoiceFilters,
} from './lib/invoice.repository';

// Phase 4.5: Calendar
export {
  CalendarEventRepository,
  type CalendarEventFilters,
} from './lib/calendar-event.repository';
export { CalendarEmbedConfigRepository } from './lib/calendar-embed-config.repository';
export {
  CatalogSyncRequestRepository,
  LEASE_TTL_MS,
  type CatalogSyncRequest,
} from './lib/catalog-sync-request.repository';
export {
  RequestThrottleRepository,
  REQUEST_THROTTLE_RETENTION_MS,
  throttleWindowStart,
  type RequestThrottleHit,
} from './lib/request-throttle.repository';
export { PosSaleRequestRepository } from './lib/pos-sale-request.repository';
export {
  PosLessonAttributionRepository,
  posLessonAttributionId,
} from './lib/pos-lesson-attribution.repository';
export { PosLessonConfigRepository } from './lib/pos-lesson-config.repository';

// Phase 5: Sales & Inventory
export { SaleRepository, type SaleFilters } from './lib/sale.repository';
export {
  InventoryMovementRepository,
  type InventoryMovementFilters,
} from './lib/inventory-movement.repository';

// Phase 5: Payouts
export {
  PayoutRepository,
  type PayoutFilters,
  type CreatePayoutInput,
  type GeneratePayoutOutcome,
} from './lib/payout.repository';
export {
  ClassInstructorStatementRepository,
  PayoutLedgerRepository,
  type ClassInstructorStatementFilters,
  type GenerateStatementOutcome,
  type StatementTransitionOutcome,
} from './lib/class-instructor-statement.repository';

// Agreements & Waivers
export {
  AgreementTemplateRepository,
  type AgreementTemplateFilters,
} from './lib/agreement-template.repository';
export {
  AgreementRequestRepository,
  type AgreementRequestFilters,
} from './lib/agreement-request.repository';
export {
  SignedAgreementRepository,
  type SignedAgreementFilters,
} from './lib/signed-agreement.repository';

// Craft Club (recurring studio-access membership)
export {
  CraftClubMemberRepository,
  craftClubEmailKey,
  type CraftClubMemberFilters,
} from './lib/craft-club-member.repository';
export {
  CraftClubTokenRepository,
  CRAFT_CLUB_ACCESS_TOKEN_TTL_MS,
  CRAFT_CLUB_SESSION_TTL_MS,
} from './lib/craft-club-token.repository';

// Music Together (separate-business early-childhood music program)
export { MusicTogetherSemesterRepository } from './lib/music-together-semester.repository';
export {
  MusicTogetherSectionRepository,
  type MusicTogetherSectionFilters,
} from './lib/music-together-section.repository';
export {
  MusicTogetherRegistrationRepository,
  type MusicTogetherRegistrationFilters,
} from './lib/music-together-registration.repository';
export {
  MusicTogetherScheduledChargeRepository,
  type MusicTogetherScheduledChargeFilters,
} from './lib/music-together-scheduled-charge.repository';
export {
  MusicTogetherWaitlistRepository,
  mtWaitlistEmailKey,
} from './lib/music-together-waitlist.repository';
export { MusicTogetherDemoRepository } from './lib/music-together-demo.repository';
export {
  MusicTogetherDemoRsvpRepository,
  mtDemoRsvpEmailKey,
} from './lib/music-together-demo-rsvp.repository';
export {
  MusicTogetherTokenRepository,
  MUSIC_TOGETHER_ACCESS_TOKEN_TTL_MS,
  MUSIC_TOGETHER_SESSION_TTL_MS,
} from './lib/music-together-token.repository';
export {
  MusicTogetherInterestRepository,
  mtInterestEmailKey,
} from './lib/music-together-interest.repository';

// Phase 5: Etsy
export {
  FirestoreTokenStorage,
  saveOAuthState,
  consumeOAuthState,
  updateTokenShopId,
} from './lib/etsy-token.repository';
export { EtsyTemplateRepository } from './lib/etsy-template.repository';
export {
  EtsyImportRepository,
  type CreateEtsyImportInput,
} from './lib/etsy-import.repository';
export { isAlreadyExists } from './lib/utilities/already-exists';
export {
  WorkShiftRepository,
  type WorkShiftChange,
  type WorkShiftRefusal,
} from './lib/work-shift.repository';
export {
  WorkShiftSettingsRepository,
  type StoredWorkShiftSettings,
} from './lib/work-shift-settings.repository';
