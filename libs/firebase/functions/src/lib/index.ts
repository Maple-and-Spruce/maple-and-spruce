/**
 * Firebase Functions utilities
 *
 * Core utilities for creating Firebase Cloud Functions with consistent
 * patterns for authentication, authorization, and error handling.
 *
 * @example
 * import { createAdminFunction, Role, throwNotFound } from '@maple/firebase/functions';
 *
 * export const createArtist = createAdminFunction<CreateArtistInput, Artist>(
 *   async (data, context) => {
 *     const artist = await ArtistRepository.create(data);
 *     return artist;
 *   }
 * );
 */

// Function builders
export {
  Functions,
  createFunction,
  createPublicFunction,
  createAuthenticatedFunction,
  createAdminFunction,
  createRoleFunction,
  assertValid,
  runChecks,
  type FunctionContext,
  type FunctionOptions,
  type RuntimeOptions,
  type ValidationResultLike,
  type ValidatorFn,
  type UniquenessCheck,
  type FunctionRoute,
  extractTrustedClientIp,
} from './functions.utility';

// App Check + request throttling for public callables (ADR-037)
export {
  resolveAppCheckMode,
  type AppCheckMode,
  type AppCheckResult,
} from './app-check.utility';
export {
  Throttle,
  THROTTLE_LIMITS,
  hashThrottleKey,
  paymentThrottles,
  emailLinkThrottles,
  signupThrottles,
  codeLookupThrottles,
  GiftCardWrongCodeLockout,
  GIFT_CARD_LOCKED_OUT_MESSAGE,
  type ThrottleRule,
  type WrongCodeKeys,
} from './throttle.utility';

// Route resolution — its own module so a spec can reach it without loading
// functions.utility's real graph (see function-route-path.ts).
export { routeNameFromPath } from './function-route-path';

// Auth utilities
export {
  Role,
  hasRole,
  hasAnyRole,
  getUserRoles,
  getAllUserRoles,
  grantRole,
  revokeRole,
  grantAdminRole,
  revokeAdminRole,
  getAdminUids,
} from './auth.utility';

// Error utilities
export {
  ErrorCode,
  throwNotFound,
  throwAlreadyExists,
  throwInvalidArgument,
  throwValidationError,
  throwFailedPrecondition,
  throwPermissionDenied,
} from './errors.utility';

// Resource-ownership checks (scoped-roles phase 2)
export {
  instructorIdForUser,
  instructorScopeForUser,
  assertOwnsAsInstructor,
  assertCanManageLesson,
  assertCanManageStudent,
  assertCanRecordInvoicePayment,
  assertCanManageDiscountProgram,
  discountProgramScopeForUser,
} from './ownership.utility';

// Lesson ↔ block enforcement (legacy #686)
export {
  assertRoomCanBeBooked,
  assertRoomIsFree,
  findConflictsForWindow,
  roomConflictMessage,
} from './room-conflict.utility';
export {
  assertLessonsFitBlock,
  resolveLessonBlock,
} from './lesson-block.utility';

// Environment utilities
export {
  FirebaseProject,
  FIREBASE_PROJECTS,
  ServiceEnvironment,
  type EnvironmentMode,
  type FirebaseProjectId,
} from './environment.utility';

// Email utilities
export { isE2ETestEmail } from './email.utility';
export { queueMail, type MailSender, type QueueMailInput } from './mail.utility';

// Shared class-registration reservation (card + hosted-checkout paths)
export {
  reserveClassRegistration,
  releaseDiscountUsage,
  priceClassOrder,
  type ClassOrderPrice,
  validateRequiredAgreements,
  generateConfirmationNumber,
  type ReserveRegistrationResult,
  type RegistrationReservationInput,
  type RegistrationClientContext,
} from './registration-reservation.utility';

// Shared inline-agreement processing (card + hosted-checkout paths)
export {
  processInlineAgreements,
  type InlineAgreementSigner,
} from './inline-agreements.utility';

// The customer's class confirmation email (card, hosted-checkout and POS paths)
export {
  queueRegistrationConfirmation,
  type RegistrationConfirmationInput,
  type RegistrationConfirmationResult,
} from './registration-confirmation.utility';

// Per-family calendar subscription utilities
export {
  FAMILY_CALENDAR_FEED_PATH_PREFIX,
  generateFamilyCalendarToken,
  apiHostingHost,
  familyCalendarFeedUrl,
  familyCalendarSubscribeUrl,
} from './family-calendar.utility';

export {
  giftSeatPrintUrl,
  giftSeatTokenMatches,
  makeGiftSeatPrintToken,
  parseGiftSeatToken,
} from './registration-gift.utility';
