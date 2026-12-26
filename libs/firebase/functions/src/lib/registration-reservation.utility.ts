/**
 * Shared class-registration reservation.
 *
 * Both payment paths must reserve a class spot identically before taking money:
 *  - `createRegistration` (inline Web Payments SDK card nonce, charged
 *    synchronously), and
 *  - `createRegistrationCheckoutLink` (Square-hosted Payment Link — the
 *    Safari/ITP fallback — confirmed later by the `payment.updated` webhook).
 *
 * This helper owns the capacity-critical, shared portion of that flow:
 *   1. validate input,
 *   2. verify the class is open,
 *   3. validate required agreement signatures,
 *   4. price the order (discount + tax),
 *   5. atomically reserve the spot by writing a `pending` registration inside
 *      the same Firestore transaction as the capacity check (and consume a
 *      discount usage).
 *
 * A `pending` registration already counts against capacity
 * (`RegistrationRepository.countByClassId` includes `pending`), so writing it
 * here IS the spot hold. Each caller then does its own payment step and flips
 * the registration to `confirmed` (card flow synchronously; hosted flow via
 * webhook). Abandoned hosted holds are released by the stale-pending reaper.
 *
 * Keeping this single-sourced prevents the two flows' capacity logic from
 * diverging — divergence there would mean overbooking.
 */
import { FieldValue } from 'firebase-admin/firestore';
import {
  ClassRepository,
  DiscountRepository,
  RegistrationRepository,
  AgreementTemplateRepository,
  getDb,
} from '@maple/firebase/database';
import {
  isClassRegistrationOpen,
  isPrivateHoursClass,
  isPrivateHourBookable,
  applyDiscount,
  isDiscountValid,
  isDiscountForProgram,
  calculateTax,
} from '@maple/ts/domain';
import { registrationValidation } from '@maple/ts/validation';
import type { CreateRegistrationRequest } from '@maple/ts/firebase/api-types';
import type { AgreementTemplate, Class, RegistrationGift } from '@maple/ts/domain';
import {
  ALREADY_REGISTERED_MESSAGE,
  REGISTRATION_IN_PROGRESS_MESSAGE,
  sameEmail,
} from '@maple/ts/domain';
import { randomBytes } from 'crypto';
import { makeGiftSeatPrintToken } from './registration-gift.utility';

/**
 * The subset of a registration request needed to validate, price, and reserve
 * a spot — everything except the payment credential. The inline card flow
 * (which additionally has a `paymentNonce`) and the hosted-checkout flow (which
 * has none) both satisfy this shape, so both reserve through the same helper.
 */
export type RegistrationReservationInput = Omit<
  CreateRegistrationRequest,
  'paymentNonce' | 'giftCardNonce'
>;

/**
 * Browser context the callable captured from the HTTP request, forwarded so
 * the Meta CAPI `Purchase` trigger can send `client_ip_address` /
 * `client_user_agent` for probabilistic matching.
 *
 * Ad-attribution signal ONLY — never authorize or price anything off these.
 */
export interface RegistrationClientContext {
  ip?: string;
  userAgent?: string;
}

/**
 * Generate a short, human-readable confirmation number.
 * Format: MS-XXXXXX (6 uppercase alphanumeric chars, no I/O/0/1).
 */
export function generateConfirmationNumber(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return `MS-${code}`;
}

/**
 * Validate that all required agreement templates have matching signature data.
 * Shared by both payment paths — a class with required agreements must not
 * reach checkout (inline or hosted) without them signed.
 */
export function validateRequiredAgreements(
  requiredTemplates: AgreementTemplate[],
  agreements: RegistrationReservationInput['agreements']
): void {
  if (requiredTemplates.length === 0) return;

  if (!agreements || agreements.length === 0) {
    throw new Error(
      'Required agreements must be signed before checkout can complete'
    );
  }

  const submittedIds = new Set(agreements.map((a) => a.templateId));
  const missingTemplates = requiredTemplates.filter(
    (t) => !submittedIds.has(t.id)
  );

  if (missingTemplates.length > 0) {
    const names = missingTemplates.map((t) => t.name).join(', ');
    throw new Error(
      `The following agreements must be signed before checkout: ${names}`
    );
  }

  for (const agreement of agreements) {
    if (!agreement.signatureData) {
      throw new Error('Signature is required for all agreements');
    }
    if (!agreement.printedName?.trim()) {
      throw new Error('Printed name is required for all agreements');
    }
    if (agreement.isMinor) {
      if (!agreement.minorName?.trim()) {
        throw new Error("Minor's name is required");
      }
      if (!agreement.guardianName?.trim()) {
        throw new Error('Parent/guardian name is required');
      }
      if (!agreement.guardianSignatureData) {
        throw new Error('Parent/guardian signature is required');
      }
    }
  }
}

/** Who a gift is for, for telling two bookings apart. Empty when not a gift. */
function giftRecipientKey(gift: { recipientName?: string } | null | undefined): string {
  return gift?.recipientName?.trim().toLowerCase() ?? '';
}

/** The gift as stored: trimmed, no empty fields, with a new print secret. */
function giftToStore(
  gift: RegistrationReservationInput['gift']
): RegistrationGift | undefined {
  if (!gift) return undefined;
  const message = gift.message?.trim();
  const recipientEmail =
    gift.sendTo === 'recipient' ? gift.recipientEmail?.trim() : undefined;
  return {
    recipientName: gift.recipientName.trim(),
    ...(recipientEmail ? { recipientEmail } : {}),
    ...(message ? { message } : {}),
    sendTo: gift.sendTo,
    printToken: makeGiftSeatPrintToken(),
  };
}

/** What a class order costs, before any gift card. */
export interface ClassOrderPrice {
  /** Price per seat times seats. */
  originalCostCents: number;
  /** Discount amount applied in cents (0 if none). */
  discountAmountCents: number;
  /** Normalized (uppercased) discount code actually applied, if any. */
  discountCode?: string;
  /** Discount document to consume a usage of, if a code applied. */
  discountIdToRedeem?: string;
  /** Pre-tax, post-discount subtotal in cents. */
  subtotalCents: number;
  /** Tax in cents. */
  taxAmountCents: number;
  /** Subtotal plus tax in cents. */
  pricePaidCents: number;
}

/**
 * Price a class order: the class price times seats, less any discount code,
 * plus tax. The single source of the registration price, shared by the
 * reservation (both payment paths) and the gift card preview (#301), so the
 * family is shown the amount they will be charged.
 *
 * `onInvalidDiscount: 'throw'` refuses an unknown, expired or other-program
 * code (checkout: the family was shown a price that depended on it).
 * `'ignore'` prices without it (a preview, as `calculateRegistrationCost`
 * does).
 */
export async function priceClassOrder(
  classEntity: Pick<Class, 'priceCents'>,
  data: { quantity: number; discountCode?: string },
  taxRatePercent: number,
  options: { onInvalidDiscount: 'throw' | 'ignore' }
): Promise<ClassOrderPrice> {
  const originalCostCents = classEntity.priceCents * data.quantity;
  let discountAmountCents = 0;
  let discountCode: string | undefined;
  let discountIdToRedeem: string | undefined;

  if (data.discountCode) {
    const discount = await DiscountRepository.findByCode(data.discountCode);
    // The customer was shown a price that depends on this code; if it's no
    // longer valid at submit time we must NOT silently charge full price.
    //
    // A code scoped to another program is rejected on the SAME branch, with
    // the same wording, as an unknown code (legacy #791). Music Together settles to a
    // separate business's Square account, so honoring an MT code here would
    // discount a Maple & Spruce class against Stephanie's promotion — and a
    // distinct message would leak which codes exist over there.
    const usable =
      !!discount &&
      isDiscountValid(discount) &&
      isDiscountForProgram(discount, 'classes');
    if (!usable && options.onInvalidDiscount === 'throw') {
      throw new Error(
        `Discount code "${data.discountCode}" is no longer valid. Please refresh and try again.`
      );
    }
    if (usable && discount) {
      const result = applyDiscount(discount, {
        unitPriceCents: classEntity.priceCents,
        quantity: data.quantity,
      });
      if (result.discountAmountCents > 0) {
        discountAmountCents = result.discountAmountCents;
        discountCode = data.discountCode.toUpperCase();
        discountIdToRedeem = discount.id;
      }
    }
  }

  const subtotalCents = Math.max(0, originalCostCents - discountAmountCents);
  const { taxAmountCents, totalCents: pricePaidCents } = calculateTax(
    subtotalCents,
    taxRatePercent
  );
  return {
    originalCostCents,
    discountAmountCents,
    discountCode,
    discountIdToRedeem,
    subtotalCents,
    taxAmountCents,
    pricePaidCents,
  };
}

/** Priced, reserved registration — everything both payment paths need next. */
export interface ReserveRegistrationResult {
  /** Firestore id of the newly-written `pending` registration (== Square referenceId). */
  registrationId: string;
  /** The class being registered for. */
  classEntity: Class;
  /** Required agreement templates for the class category (for post-reserve processing). */
  requiredTemplates: AgreementTemplate[];
  /** Human-readable confirmation number stamped on the registration. */
  confirmationNumber: string;
  /** Pre-tax, post-discount subtotal in cents. */
  subtotalCents: number;
  /** Tax charged in cents. */
  taxAmountCents: number;
  /** Grand total in cents (subtotal + tax). */
  pricePaidCents: number;
  /** Tax rate applied, as a percentage. */
  taxRatePercent: number;
  /** Normalized (uppercased) discount code actually applied, if any. */
  discountCode?: string;
  /** Discount amount applied in cents (0 if none). */
  discountAmountCents: number;
  /**
   * Id of the discount whose usage this reservation consumed, if any. Pass it
   * to `releaseDiscountUsage` when the payment then fails.
   */
  redeemedDiscountId?: string;
  /** The gift as stored, with its print secret, when the seat is a gift. */
  gift?: RegistrationGift;
}

/**
 * Give a consumed discount use back after a failed payment.
 *
 * The seat is freed on that path and the family was never charged, so keeping
 * the use would lock them out of a single-use code (every referral code is
 * one) on their very next try. This is NOT the customer-cancellation path,
 * where usage stays consumed by design.
 *
 * Never throws: a bookkeeping failure here must not mask the payment error the
 * caller is about to surface.
 */
export async function releaseDiscountUsage(
  discountId: string | undefined,
  registrationId: string
): Promise<void> {
  if (!discountId) return;
  try {
    await DiscountRepository.getDocRef(discountId).update({
      usageCount: FieldValue.increment(-1),
      updatedAt: new Date(),
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: 'discount_release_failed',
        registrationId,
        discountId,
        message: error instanceof Error ? error.message : String(error),
      })
    );
  }
}

/**
 * Validate, price, and atomically reserve a `pending` class registration.
 *
 * Throws on validation failure, a closed class, missing required agreements,
 * an invalid/expired discount, or insufficient capacity — in every case
 * WITHOUT writing anything (the capacity check and the write share one
 * transaction). On success the `pending` registration exists and holds the
 * spot; the caller is responsible for taking payment and confirming it.
 *
 * @param data          the registration request (same shape both flows use)
 * @param taxRatePercent the sales-tax rate (from Square config)
 */
export async function reserveClassRegistration(
  data: RegistrationReservationInput,
  taxRatePercent: number,
  clientContext: RegistrationClientContext = {}
): Promise<ReserveRegistrationResult> {
  // 1. Validate input
  const validationResult = registrationValidation(data);
  if (!validationResult.isValid()) {
    const errors = validationResult.getErrors();
    const errorMessages = Object.entries(errors)
      .map(([field, msgs]) => `${field}: ${msgs.join(', ')}`)
      .join('; ');
    throw new Error(`Validation failed: ${errorMessages}`);
  }

  // Cross-check quantity vs. the attendees array when the client sent it, so a
  // stale UI can't book a different number of spots than it described.
  const additionalAttendees = data.additionalAttendees ?? [];
  if (
    data.additionalAttendees !== undefined &&
    data.quantity !== 1 + additionalAttendees.length
  ) {
    throw new Error(
      `Quantity (${data.quantity}) must equal 1 + additionalAttendees.length (${1 + additionalAttendees.length}).`
    );
  }

  // 2. Verify class exists and is open for registration
  const classEntity = await ClassRepository.findById(data.classId);
  if (!classEntity) {
    throw new Error(`Class not found: ${data.classId}`);
  }
  if (!isClassRegistrationOpen(classEntity)) {
    throw new Error('This class is not currently open for registration');
  }

  // 2b. A private-hours class sells one hour to one group. The request names
  // the hour; it must be one of the class's sessions and still ahead.
  const privateHours = isPrivateHoursClass(classEntity);
  let slotStart: Date | undefined;
  let groupSize: number | undefined;
  if (privateHours) {
    if (!data.slotStart) {
      throw new Error('Pick a time for your group');
    }
    slotStart = new Date(data.slotStart);
    if (!isPrivateHourBookable(classEntity, slotStart)) {
      throw new Error('That time is no longer available. Please pick another.');
    }
    if (data.quantity !== 1 || additionalAttendees.length > 0) {
      throw new Error('A private hour is booked once for the whole group');
    }
    if (data.gift) {
      throw new Error('A private hour cannot be booked as a gift online');
    }
    groupSize = data.groupSize;
    if (!groupSize || groupSize < 1 || groupSize > classEntity.capacity) {
      throw new Error(
        `Group size must be between 1 and ${classEntity.capacity}`
      );
    }
  } else if (data.slotStart !== undefined || data.groupSize !== undefined) {
    throw new Error('This class is booked by the seat, not by the hour');
  }

  // 3. Required agreements must be signed before checkout (inline or hosted)
  const requiredTemplates = classEntity.categoryId
    ? await AgreementTemplateRepository.findRequiredForCategory(
        classEntity.categoryId
      )
    : [];
  if (requiredTemplates.length > 0) {
    // A buyer cannot sign for the person coming, so the form does not offer a
    // gift for these classes.
    if (data.gift) {
      throw new Error(
        'This class needs a signature from the person coming, so it cannot be given as a gift online. Please contact us and we will help.'
      );
    }
      validateRequiredAgreements(requiredTemplates, data.agreements);
  }

  // 4. Price the order (optional discount, then tax)
  const {
    discountAmountCents,
    discountCode,
    discountIdToRedeem,
    subtotalCents,
    taxAmountCents,
    pricePaidCents,
  } = await priceClassOrder(classEntity, data, taxRatePercent, {
    onInvalidDiscount: 'throw',
  });

  // 5. Reserve the spot atomically (capacity check + write share one txn)
  const db = getDb();
  const registrationDocRef = RegistrationRepository.getDocRef();
  const confirmationNumber = generateConfirmationNumber();

  const gift = giftToStore(data.gift);

  await db.runTransaction(async (transaction) => {
    // === Reads before writes ===
    const existingSnapshot = await transaction.get(
      db
        .collection('registrations')
        .where('classId', '==', data.classId)
        .where('status', 'in', ['pending', 'confirmed'])
    );

    const discountRef = discountIdToRedeem
      ? DiscountRepository.getDocRef(discountIdToRedeem)
      : undefined;
    const discountSnap = discountRef
      ? await transaction.get(discountRef)
      : undefined;

    // === Validation ===
    // One registration per buyer per class, unless they say they mean it.
    // A slow checkout invites a second press of pay, a reload or a second
    // tab, and each would otherwise be a new registration and a new charge.
    // Same snapshot as the capacity check, so no new index and no race: two
    // requests from one buyer cannot both pass inside this transaction.
    // A private hour is left out: the hour itself is already one-per-booking,
    // and booking a different hour is a different purchase.
    if (!slotStart) {
      const sameBuyer = existingSnapshot.docs
        .map((doc) => doc.data())
        .filter((held) => sameEmail(held.customerEmail, data.customerEmail));
      // A pending one is being paid right now (card in flight, or a Square
      // checkout page open). Paying again could charge twice, so this is
      // refused even when the buyer asks to register again. The stale-hold
      // reaper frees an abandoned one after its TTL.
      if (sameBuyer.some((held) => held.status === 'pending')) {
        throw new Error(REGISTRATION_IN_PROGRESS_MESSAGE);
      }
      // A seat for oneself and a gift, or gifts for two people, are different
      // purchases. The same person twice is the repeat worth stopping.
      const samePerson = sameBuyer.filter(
        (held) => giftRecipientKey(held.gift) === giftRecipientKey(data.gift)
      );
      if (samePerson.length > 0 && !data.registerAgain) {
        throw new Error(ALREADY_REGISTERED_MESSAGE);
      }
    }

    if (slotStart) {
      // One active registration per hour. Same query as seats (no new index):
      // the hour is matched here rather than in a where clause.
      const slotMs = slotStart.getTime();
      const taken = existingSnapshot.docs.some((doc) => {
        const held = doc.data().slotStart;
        const heldDate: Date | undefined = held?.toDate?.() ?? held;
        return heldDate ? new Date(heldDate).getTime() === slotMs : false;
      });
      if (taken) {
        throw new Error('That time was just booked. Please pick another.');
      }
    }

    const currentSpotsTaken = existingSnapshot.docs.reduce(
      (sum, doc) => sum + (doc.data().quantity || 1),
      0
    );
    const spotsNeeded = data.quantity;
    if (!slotStart && currentSpotsTaken + spotsNeeded > classEntity.capacity) {
      const spotsRemaining = classEntity.capacity - currentSpotsTaken;
      throw new Error(
        spotsRemaining <= 0
          ? 'This class is full'
          : `Only ${spotsRemaining} spot${spotsRemaining === 1 ? '' : 's'} remaining`
      );
    }

    if (discountRef && discountSnap) {
      const fresh = discountSnap.data();
      if (!fresh || fresh.status !== 'active') {
        throw new Error('Discount code is no longer available');
      }
      const expiresAt = fresh.expiresAt?.toDate?.() ?? fresh.expiresAt;
      if (expiresAt && new Date() > new Date(expiresAt)) {
        throw new Error('Discount code has expired');
      }
      const usageLimit =
        typeof fresh.usageLimit === 'number' ? fresh.usageLimit : null;
      const usageCount =
        typeof fresh.usageCount === 'number' ? fresh.usageCount : 0;
      if (usageLimit !== null && usageCount >= usageLimit) {
        throw new Error('Discount code has reached its usage limit');
      }
    }

    // === Writes ===
    const now = new Date();
    const persistedAttendees = additionalAttendees
      .map((a) => ({
        name: a.name?.trim() || undefined,
        email: a.email?.trim() || undefined,
      }))
      .filter((a) => a.name || a.email);

    transaction.set(registrationDocRef, {
      classId: data.classId,
      customerEmail: data.customerEmail,
      customerName: data.customerName,
      customerPhone: data.customerPhone || null,
      // Consent to marketing email: an explicit `true` and nothing else.
      marketingOptIn: data.marketingOptIn === true,
      // Consent to texts, the same way.
      textReminderOptIn: data.textReminderOptIn === true,
      textReviewOptIn: data.textReviewOptIn === true,
      quantity: data.quantity,
      additionalAttendees:
        persistedAttendees.length > 0 ? persistedAttendees : null,
      gift: gift ?? null,
      // Private hours: the hour held, and the host's rough headcount.
      slotStart: slotStart ?? null,
      groupSize: groupSize ?? null,
      pricePaidCents,
      subtotalCents,
      taxAmountCents,
      taxRatePercent,
      discountCode: discountCode || null,
      discountAmountCents: discountAmountCents || null,
      status: 'pending',
      source: 'web',
      notes: data.notes || null,
      confirmationNumber,
      // Meta ad-attribution, captured by the widget / HTTP request. Read by
      // `sendRegistrationConversion` when the doc flips to `confirmed`. Stored
      // as explicit nulls (not omitted) so the field set is stable across the
      // inline and hosted-checkout paths.
      fbp: data.metaAttribution?.fbp || null,
      fbc: data.metaAttribution?.fbc || null,
      eventSourceUrl: data.metaAttribution?.eventSourceUrl || null,
      // GA4 ids, so the server-side GA4 `purchase` joins the buyer's session
      // and is credited to the channel they arrived from.
      gaClientId: data.gaAttribution?.clientId || null,
      gaSessionId: data.gaAttribution?.sessionId || null,
      clientIp: clientContext.ip || null,
      clientUserAgent: clientContext.userAgent || null,
      createdAt: now,
      updatedAt: now,
    });

    // Consume one discount usage atomically. Per product decision usage is
    // NOT restored on later cancellation — single-use means single-use.
    if (discountRef) {
      transaction.update(discountRef, {
        usageCount: FieldValue.increment(1),
        updatedAt: now,
      });
    }
  });

  return {
    registrationId: registrationDocRef.id,
    classEntity,
    requiredTemplates,
    confirmationNumber,
    subtotalCents,
    taxAmountCents,
    pricePaidCents,
    taxRatePercent,
    discountCode,
    discountAmountCents,
    redeemedDiscountId: discountIdToRedeem,
    ...(gift ? { gift } : {}),
  };
}
