/**
 * Validation library
 *
 * Vest validation suites for Maple & Spruce domain types.
 * These can be used on both client and server for consistent validation.
 *
 * @example
 * import { artistValidation } from '@maple/ts/validation';
 *
 * const result = artistValidation(formData);
 * if (!result.isValid()) {
 *   const errors = result.getErrors();
 *   // { name: ['Name is required'], email: ['Email must be valid'] }
 * }
 */

export { artistValidation } from './artist.validation';
export { categoryValidation } from './category.validation';
export { productValidation } from './product.validation';
export { saleValidation } from './sale.validation';
export { payoutValidation } from './payout.validation';
export {
  generateClassInstructorStatementValidation,
  markClassInstructorStatementPaidValidation,
  recordClassInstructorPaymentValidation,
  type GenerateClassInstructorStatementInput,
  type MarkClassInstructorStatementPaidInput,
  type RecordClassInstructorPaymentInput,
} from './class-instructor-statement.validation';
export { inventoryMovementValidation } from './inventory-movement.validation';
export { syncConflictResolutionValidation } from './sync-conflict.validation';

// Phase 3: Classes & Workshops
export { instructorValidation } from './instructor.validation';
export { classValidation } from './class.validation';
export { roomValidation } from './room.validation';
export { classCategoryValidation } from './class-category.validation';

// Phase 3c: Registration & Discounts
export {
  discountValidation,
  type DiscountValidationInput,
} from './discount.validation';
export {
  registrationValidation,
  STAFF_NOTES_MAX_LENGTH,
  type RegistrationValidationInput,
} from './registration.validation';
export {
  classWaitlistValidation,
  type ClassWaitlistValidationInput,
} from './class-waitlist.validation';
export { suggestEmailCorrection } from './email-typo';

// Phase 4: Music Lessons
export { studentValidation } from './student.validation';
export { hopeProductValidation } from './hope-product.validation';
export { hopeOrderValidation } from './hope-order.validation';
export { lessonValidation, lessonSeriesValidation } from './lesson.validation';
export { lessonBlockValidation } from './lesson-block.validation';
export { invoiceValidation } from './invoice.validation';

// Phase 4.5: Calendar
export { calendarEventValidation } from './calendar-event.validation';

// Agreements & Waivers
export {
  agreementTemplateValidation,
  type AgreementTemplateValidationInput,
} from './agreement-template.validation';
export {
  agreementSigningValidation,
  type AgreementSigningValidationInput,
} from './agreement-signing.validation';

// Shared helpers
export {
  imageUploadValidation,
  DEFAULT_IMAGE_MIME_TYPES,
  DEFAULT_IMAGE_MAX_BYTES,
  type ImageUploadValidationInput,
} from './image-upload.validation';
export { hasHdrData, fileHasHdrData } from './image-hdr';

// Lead attribution (Tally → GA4 + Meta CAPI)
export {
  tallyLeadValidation,
  type TallyLeadValidationInput,
} from './tally-lead.validation';

// Craft Club (recurring studio-access membership)
export {
  craftClubMemberValidation,
  type CraftClubMemberValidationInput,
} from './craft-club-member.validation';

// Music Together (separate-business early-childhood music program)
export {
  musicTogetherRegistrationValidation,
  type MusicTogetherRegistrationValidationInput,
  type MusicTogetherChildInput,
} from './music-together-registration.validation';
export {
  musicTogetherSectionValidation,
  type MusicTogetherSectionValidationInput,
  type MusicTogetherSessionInput,
  type MusicTogetherInstallmentInput,
} from './music-together-section.validation';
export {
  musicTogetherWaitlistValidation,
  type MusicTogetherWaitlistValidationInput,
} from './music-together-waitlist.validation';
export {
  musicTogetherDemoValidation,
  type MusicTogetherDemoValidationInput,
} from './music-together-demo.validation';
export {
  musicTogetherDemoRsvpValidation,
  type MusicTogetherDemoRsvpValidationInput,
} from './music-together-demo-rsvp.validation';
export {
  musicTogetherInterestValidation,
  type MusicTogetherInterestValidationInput,
} from './music-together-interest.validation';
export {
  musicTogetherSemesterValidation,
  type MusicTogetherSemesterValidationInput,
  type MusicTogetherSemesterBreakInput,
} from './music-together-semester.validation';
export * from './lesson-billing-rule.validation';
export * from './inbox-dismissal.validation';
export * from './class-month-plan.validation';
export {
  giftCardPurchaseValidation,
  type GiftCardPurchaseValidationInput,
} from './gift-card-purchase.validation';
export {
  issueGiftCardValidation,
  markClassCertificateValidation,
  type IssueGiftCardValidationInput,
  type MarkClassCertificateValidationInput,
} from './gift-card-admin.validation';
export {
  printGiftCertificatesValidation,
  type PrintGiftCertificatesValidationInput,
} from './gift-certificate-print.validation';
export {
  giftCardSettingsValidation,
  type GiftCardSettingsValidationInput,
} from './gift-card-settings.validation';
export {
  newsletterSignupValidation,
  type NewsletterSignupValidationInput,
} from './newsletter-signup.validation';
export {
  workShiftValidation,
  workShiftSettingsValidation,
  type WorkShiftValidationInput,
  type WorkShiftSettingsValidationInput,
} from './work-shift.validation';
