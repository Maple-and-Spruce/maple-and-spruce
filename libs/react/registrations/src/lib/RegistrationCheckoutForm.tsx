'use client';

import {
  useCallback,
  useMemo,
  useReducer,
  useRef,
  useEffect,
  useLayoutEffect,
} from 'react';
import {
  Box,
  Typography,
  TextField,
  Button,
  Alert,
  CircularProgress,
  Checkbox,
  FormControlLabel,
  IconButton,
  Link,
  Skeleton,
  ThemeProvider,
} from '@mui/material';
import {
  useSignal,
  useComputed,
  useSignals,
  batch,
} from '@maple/react/signals';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import { fonts } from '@maple/react/theme';
import {
  SquareCardForm,
  WALLET_BUTTON_HEIGHT,
  WALLET_BUTTON_RADIUS,
} from './SquareCardForm';
import type { CardTokenizeResult, GiftCardFieldApi } from './SquareCardForm';
import { GiftCardSection, type GiftCardStatus } from './GiftCardSection';
import { CostSummary } from './CostSummary';
import { MarketingOptIn } from './MarketingOptIn';
import { NO_TEXTS, TextOptIn, type TextChoices } from './TextOptIn';
import { GiftSeatFields, NO_GIFT, type GiftSeatValues } from './GiftSeatFields';
import { ShortRegistrationFields } from './ShortRegistrationFields';
import { ShortCostLines } from './ShortCostLines';
import {
  shortFormTheme,
  shortFormTokens,
  shortMainButtonStyle,
} from './short-form-theme';
import { SigningForm } from '@maple/react/agreements';
import type {
  PublicClass,
  AgreementSection,
  Attendee,
  CheckoutPaymentMethod,
  ApplePayPageMessage,
} from '@maple/ts/domain';
import { APPLE_PAY_MESSAGE, parseApplePayWindowMessage } from '@maple/ts/domain';
import type {
  CalculateRegistrationCostResponse,
  RegistrationGiftInput,
  CreateRegistrationResponse,
  InlineAgreementSigningData,
  PreviewGiftCardForClassRequest,
  PreviewGiftCardForClassResponse,
} from '@maple/ts/firebase/api-types';
import { registrationValidation } from '@maple/ts/validation';
import {
  freeCancellationUntil,
  groupPrivateHoursByDay,
  isAlreadyRegisteredMessage,
  isRegistrationInProgressMessage,
} from '@maple/ts/domain';
import { FreeCancellationNote } from './FreeCancellationNote';
import { PrivateHourPicker } from './PrivateHourPicker';
import { HourWaitlistForm, type HourWaitlistStatus } from './HourWaitlistForm';
import { EmailTypoHint } from './EmailTypoHint';
import { formatPhoneNumber } from './formatPhoneNumber';
import { customerFacingMessage } from './customer-facing-message';
import {
  checkoutErrorMessage,
  isVerificationRefused,
  mayAlreadyBePaid,
} from './checkout-error-message';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * UI-side attendee row. `nameRevealed` and `sendConfirmation` are pure UI
 * state — they decide whether the name field and email field are shown. The
 * domain payload only carries `name` and `email` when the user filled them.
 */
interface AttendeeRow {
  nameRevealed: boolean;
  sendConfirmation: boolean;
  name: string;
  email: string;
}

/** Template summary returned by getRequiredAgreementsForClass */
export interface RequiredAgreementTemplate {
  templateId: string;
  templateName: string;
  sections: AgreementSection[];
  supportsMinor: boolean;
}

/**
 * Firebase callable errors have a `code` and `message` property.
 * When the backend returns a structured error, the message contains
 * the user-friendly text. If the message is a generic code like
 * "internal", fall back to a helpful default.
 */
interface FirebaseError {
  code?: string;
  message?: string;
  details?: unknown;
}

const GENERIC_ERROR_CODES = new Set([
  'internal',
  'INTERNAL',
  'unknown',
  'UNKNOWN',
]);

function extractErrorMessage(error: unknown): string {
  const fallback =
    'Something went wrong processing your payment. Please try again.';

  if (!error) return fallback;

  // Firebase FunctionsError (from httpsCallable)
  const fbError = error as FirebaseError;
  const fbMessage = customerFacingMessage(fbError.message ?? '');
  if (fbMessage && !GENERIC_ERROR_CODES.has(fbMessage)) {
    return fbMessage;
  }

  // Standard Error
  const errorMessage =
    error instanceof Error ? customerFacingMessage(error.message) : '';
  if (errorMessage && !GENERIC_ERROR_CODES.has(errorMessage)) {
    return errorMessage;
  }

  return fallback;
}

/** A wallet approved a payment the form then could not send. */
const WALLET_FORM_INCOMPLETE_MESSAGE =
  'Please complete all required fields and agreements before paying.';

/** The order changed between opening a wallet and approving the payment. */
const WALLET_ORDER_CHANGED_MESSAGE =
  'Your order changed after you started paying, so nothing was charged. Check the new total on the class page, then pay again.';

/** `window.open` returned nothing: a pop-up blocker stopped the Apple Pay window. */
const APPLE_PAY_BLOCKED_MESSAGE =
  'Your browser blocked the Apple Pay window. Allow pop-ups for this site, or pay with a card below.';

/** What paying with a wallet token came to, told back to the Apple Pay window. */
type WalletSubmitOutcome = { ok: true } | { ok: false; message: string };

/**
 * Count one step of the Apple Pay flow in GA (`apple_pay_step`), so a run of
 * buyers stopping at the same step shows up. Never throws into checkout.
 */
function reportApplePayStep(step: string): void {
  try {
    (
      window as unknown as { gtag?: (...args: unknown[]) => void }
    ).gtag?.('event', 'apple_pay_step', { step });
  } catch {
    // Telemetry must not break the form.
  }
}

/**
 * Count why the form sent a buyer to Square's hosted checkout up front, so how
 * often App Check turns families away is visible in GA. Never throws.
 */
function reportCheckoutRoute(reason: 'browser_unverified'): void {
  try {
    (
      window as unknown as { gtag?: (...args: unknown[]) => void }
    ).gtag?.('event', 'hosted_checkout_offered', { reason });
  } catch {
    // Telemetry must not break the form.
  }
}

/** Shown when the Google Pay sheet closes without a usable payment. */
const GOOGLE_PAY_FAILED_MESSAGE =
  'Google Pay could not complete this payment. Please try again, or pay by card below.';

/**
 * Count a failed payment in GA, so a run of failures is visible without
 * reading logs. Telemetry must never throw back into checkout.
 */
function reportPaymentFailed(info: {
  method: CheckoutPaymentMethod;
  attempt: number;
  message: string;
}): void {
  try {
    (
      window as unknown as { gtag?: (...args: unknown[]) => void }
    ).gtag?.('event', 'payment_failed', {
      payment_method: info.method,
      attempt: info.attempt,
      // Our own wording for the failure, never anything the buyer typed.
      reason: info.message.slice(0, 100),
    });
  } catch {
    // Never let a telemetry failure break the form.
  }
}

/**
 * A gift card problem in plain words. The server's message is already
 * written for families (unknown card, no balance, not active); anything
 * generic gets a gentle fallback.
 */
function extractGiftCardErrorMessage(error: unknown): string {
  const message =
    (error as FirebaseError | undefined)?.message ??
    (error instanceof Error ? error.message : undefined);
  const text = message ? customerFacingMessage(message) : '';
  if (text && !GENERIC_ERROR_CODES.has(text)) return text;
  return "We couldn't check that gift card. Please try again.";
}

interface RegistrationCheckoutFormProps {
  publicClass: PublicClass;
  squareApplicationId: string;
  squareLocationId: string;
  /**
   * @deprecated No longer used. The Square SDK environment is derived from
   * `squareApplicationId`'s prefix (sandbox- vs production), so it can differ
   * from the data backend. Accepted for backwards compatibility only.
   */
  env?: string;
  /** URL of the Apple Pay checkout page hosted on a domain verified for Apple Pay */
  applePayCheckoutUrl?: string;
  /** Whether to show digital wallet buttons (Apple Pay / Google Pay). Default false. */
  showDigitalWallets?: boolean;
  /** Required agreements that must be signed before checkout */
  requiredAgreements?: RequiredAgreementTemplate[];
  onCalculateCost: (
    classId: string,
    quantity: number,
    discountCode?: string
  ) => Promise<CalculateRegistrationCostResponse>;
  onSubmit: (data: {
    classId: string;
    customerEmail: string;
    customerName: string;
    customerPhone?: string;
    /** The buyer ticked "Add me to your mailing list". */
    marketingOptIn?: boolean;
    /** The two "Text me" boxes. */
    textReminderOptIn?: boolean;
    textReviewOptIn?: boolean;
    quantity: number;
    additionalAttendees?: Attendee[];
    /** The first seat is a gift for someone else. */
    gift?: RegistrationGiftInput;
    slotStart?: string;
    groupSize?: number;
    discountCode?: string;
    notes?: string;
    /** Empty when a gift card covers the whole order. */
    paymentNonce: string;
    /** Fresh gift card token, only when a gift card is applied (#301). */
    giftCardNonce?: string;
    /** How the buyer paid, stored on the registration for reporting. */
    paymentMethod?: CheckoutPaymentMethod;
    agreements?: InlineAgreementSigningData[];
    /** The buyer chose to register again with an email already registered. */
    registerAgain?: boolean;
  }) => Promise<CreateRegistrationResponse>;
  /**
   * Offer "Have a gift card or class voucher?" (#301). When omitted, no gift card field is
   * created and the form is exactly as it was. Reads the card on the server
   * and returns what it would pay.
   */
  onPreviewGiftCard?: (
    request: PreviewGiftCardForClassRequest
  ) => Promise<PreviewGiftCardForClassResponse>;
  /**
   * Fallback when the embedded Square card form can't initialize (e.g. Safari
   * ITP). Given the same registration data minus the card nonce, it reserves a
   * spot and returns a Square-hosted checkout URL the form redirects to. When
   * omitted, no fallback is offered.
   */
  onHostedCheckout?: (data: {
    classId: string;
    customerEmail: string;
    customerName: string;
    customerPhone?: string;
    /** The buyer ticked "Add me to your mailing list". */
    marketingOptIn?: boolean;
    /** The two "Text me" boxes. */
    textReminderOptIn?: boolean;
    textReviewOptIn?: boolean;
    quantity: number;
    additionalAttendees?: Attendee[];
    /** The first seat is a gift for someone else. */
    gift?: RegistrationGiftInput;
    slotStart?: string;
    groupSize?: number;
    discountCode?: string;
    notes?: string;
    agreements?: InlineAgreementSigningData[];
    registerAgain?: boolean;
  }) => Promise<{ checkoutUrl: string }>;
  onSuccess: (details: {
    confirmationNumber: string;
    customerName: string;
    customerEmail: string;
    pricePaidCents: number;
    quantity: number;
    agreementsSigned?: boolean;
    /** Private hours: ISO start of the hour booked. */
    slotStart?: string;
    /** Set when the first seat is a gift. */
    gift?: Pick<RegistrationGiftInput, 'recipientName' | 'sendTo'>;
    /** Gift card payments (#301), only when a gift card paid. Last 4 only. */
    giftCardLast4?: string;
    giftCardPaidCents?: number;
    cardPaidCents?: number;
    classCertificateCoverCents?: number;
  }) => void;
  /**
   * Private hours: join the waitlist for a booked hour. When given, booked
   * hours can be picked to open a waitlist form for that hour.
   */
  onJoinHourWaitlist?: (
    slotStart: string,
    email: string
  ) => Promise<{ added: boolean }>;
  /**
   * Whether this browser can pass the bot check (App Check, ADR-037) that the
   * payment endpoints require. Called once when the form mounts. When it
   * resolves false and `onHostedCheckout` is given, the form offers Square's
   * hosted checkout as the way to pay from the start, instead of letting the
   * buyer fill in the form and be refused when they press pay.
   */
  checkBrowserVerification?: () => Promise<boolean>;
  /**
   * What the buyer sees. `full` (the default) is the form as it has always
   * been. `short` asks for name, email and number of people, with the rest
   * behind a link. Both collect the same answers and pay the same way.
   */
  layout?: RegistrationFormLayout;
  /** Offer the two "Text me" boxes. Default false. */
  offerTexts?: boolean;
  /**
   * `publicClass` is a stand-in with only its id and seat count, and the real
   * class and its agreements are still on their way. The fields work, so a
   * buyer can start at once; nothing can be paid until this turns false.
   *
   * This is also what Webflow's server renders, so while it is true the form
   * must not depend on the browser, or React throws the server's HTML away.
   */
  detailsLoading?: boolean;
}

export type RegistrationFormLayout = 'full' | 'short';

/** Read a signal only so that a computed runs again when it changes. */
function dependOn(signal: { readonly value: unknown }): unknown {
  return signal.value;
}

/** One list, not a new one each render, which would look like a change. */
const NO_AGREEMENTS: RequiredAgreementTemplate[] = [];

export function RegistrationCheckoutForm({
  publicClass,
  squareApplicationId,
  squareLocationId,
  applePayCheckoutUrl,
  showDigitalWallets = false,
  requiredAgreements = NO_AGREEMENTS,
  onCalculateCost,
  onSubmit,
  onHostedCheckout,
  onSuccess,
  onJoinHourWaitlist,
  onPreviewGiftCard,
  checkBrowserVerification,
  layout = 'full',
  offerTexts = false,
  detailsLoading = false,
}: RegistrationCheckoutFormProps) {
  useSignals();
  // Computed signals do not notice a changed prop. Those that read the class
  // or its agreements also read this, which is bumped when the real ones land.
  const detailsVersion = useSignal(0);
  useLayoutEffect(() => {
    detailsVersion.value += 1;
  }, [publicClass, requiredAgreements, detailsLoading, detailsVersion]);
  const isShort = layout === 'short';

  // Customer info
  const customerName = useSignal('');
  const customerEmail = useSignal('');
  const customerPhone = useSignal('');
  // Never ticked for them: only their own tick is consent.
  const marketingOptIn = useSignal(false);
  const textChoices = useSignal<TextChoices>(NO_TEXTS);
  const additionalAttendees = useSignal<AttendeeRow[]>([]);
  const giftSeat = useSignal<GiftSeatValues>(NO_GIFT);
  const discountCode = useSignal('');
  const notes = useSignal('');
  // Private-hours classes: the day, the hour, and the group's rough size.
  const isPrivateHours = publicClass.format === 'privateHours';
  const hourDays = useMemo(
    () =>
      isPrivateHours
        ? groupPrivateHoursByDay(
            publicClass.sessions,
            publicClass.durationMinutes,
            publicClass.bookedSlotStarts ?? []
          )
        : [],
    [isPrivateHours, publicClass]
  );
  const selectedDay = useSignal<string | null>(
    hourDays.find((d) => d.openCount > 0)?.key ?? hourDays[0]?.key ?? null
  );
  const selectedSlot = useSignal<string | null>(null);
  const groupSize = useSignal<number | null>(null);
  // A booked hour picked to join its waitlist, and that form's state.
  const waitlistSlot = useSignal<string | null>(null);
  const waitlistEmail = useSignal('');
  const waitlistStatus = useSignal<HourWaitlistStatus>({ kind: 'idle' });
  const waitlistDay = hourDays.find((d) =>
    d.hours.some((h) => h.start === waitlistSlot.value)
  );

  const formRef = useRef<HTMLDivElement | null>(null);

  // Quantity is derived: registrant + extras. Kept as a computed so all the
  // existing pricing/capacity code that reads `quantity.value` still works.
  const quantity = useComputed(() => 1 + additionalAttendees.value.length);

  // Cost state
  const costBreakdown = useSignal<CalculateRegistrationCostResponse | null>(
    null
  );
  const isCalculating = useSignal(false);
  // The order the price on screen is for. The server charges for whatever is
  // submitted and does not compare it with the price shown, so paying waits
  // until that price is for the current people and code.
  const pricedFor = useSignal<{ quantity: number; code: string } | null>(null);
  const priceFailed = useSignal(false);
  const latestPriceRequest = useRef(0);
  const priceIsCurrent = useComputed(
    () =>
      !isCalculating.value &&
      pricedFor.value?.quantity === quantity.value &&
      pricedFor.value.code === discountCode.value.trim()
  );
  // What a wallet was opened for. Its window or sheet does not stop the buyer
  // editing the page, so the approval is checked against this when it lands.
  const walletAmountCents = useRef<number | null>(null);
  const [, redrawPrice] = useReducer((n: number) => n + 1, 0);

  // Form state — isSubmitting is a signal, not React state, so mutations
  // are synchronous. Setting it to true at the top of handleSubmit both
  // flips the button to its disabled state immediately AND short-circuits
  // any re-entrant call from a rapid second click, which is the race that
  // caused duplicate charges.
  const isSubmitting = useSignal(false);
  const submitError = useSignal<string | null>(null);
  // How many times paying has failed. From the second failure the form offers
  // more than the same message again (prod showed families retrying the same
  // declined card up to six times).
  const failedPayAttempts = useSignal(0);
  // Set when the server said this email is already registered for the class
  // and the buyer chose to register again anyway. Cleared when the email
  // changes, since the choice was about that email.
  const registerAgain = useSignal(false);
  const payErrorRef = useRef<HTMLDivElement | null>(null);
  const isCardReady = useSignal(false);
  // Set when the embedded Square card form fails to initialize (e.g. Safari
  // ITP). Reveals the hosted-checkout fallback so the buyer isn't dead-ended.
  const cardInitFailed = useSignal(false);
  // Set when the server refused the last payment because the page could not
  // prove it is a real browser (App Check). Nothing was charged, and trying
  // again here will not help, so the form offers Square's hosted page, which
  // does not need the check.
  const verificationRefused = useSignal(false);
  // Set when the check on mount says this browser cannot pass App Check, so
  // any payment from here would be refused. The form then leads with
  // Square's hosted page, before the buyer has pressed anything.
  const browserUnverified = useSignal(false);
  useEffect(() => {
    if (!checkBrowserVerification || detailsLoading) return;
    let active = true;
    checkBrowserVerification()
      .then((verified) => {
        if (!active || verified) return;
        browserUnverified.value = true;
        reportCheckoutRoute('browser_unverified');
      })
      .catch(() => {
        // The check never rejects; if it somehow does, keep the card form.
      });
    return () => {
      active = false;
    };
  }, [checkBrowserVerification, browserUnverified, detailsLoading]);
  const quantityWarning = useSignal<string | null>(null);
  // Gate field errors until the user has attempted a submit once — mirrors
  // the ClassForm/ArtistForm pattern so users aren't yelled at mid-typing.
  const showValidationErrors = useSignal(false);

  // Agreement signing state — tracks completed inline signatures
  const signedAgreements = useSignal<Map<string, InlineAgreementSigningData>>(
    new Map()
  );
  const currentAgreementIndex = useSignal(0);
  const hasRequiredAgreements = requiredAgreements.length > 0;
  // Not for a private hour (one booking for a group), nor for a class that
  // needs a signature now: the buyer cannot sign for the person coming.
  const canGiveSeat = !isPrivateHours && !hasRequiredAgreements;
  const giftPayload = useComputed<RegistrationGiftInput | undefined>(() => {
    dependOn(detailsVersion);
    const seat = giftSeat.value;
    if (!canGiveSeat || !seat.isGift) return undefined;
    const message = seat.message.trim();
    return {
      recipientName: seat.recipientName.trim(),
      sendTo: seat.sendTo,
      ...(message ? { message } : {}),
      ...(seat.sendTo === 'recipient'
        ? { recipientEmail: seat.recipientEmail.trim() }
        : {}),
    };
  });
  const allAgreementsSigned = useComputed(() => {
    dependOn(detailsVersion);
    return (
      !hasRequiredAgreements ||
      requiredAgreements.every((a) => signedAgreements.value.has(a.templateId))
    );
  });

  // Derived state — guaranteed in sync with its inputs.
  const isFull = useComputed(() => {
    dependOn(detailsVersion);
    return publicClass.spotsRemaining <= 0;
  });
  const maxQuantity = useComputed(() => {
    dependOn(detailsVersion);
    return Math.min(10, publicClass.spotsRemaining);
  });
  const discountApplied = useComputed(
    () => (costBreakdown.value?.discountAmountCents ?? 0) > 0
  );
  const isButtonDisabled = useComputed(
    () =>
      isSubmitting.value ||
      !isCardReady.value ||
      isFull.value ||
      !allAgreementsSigned.value
  );

  // ============================================================
  // VALIDATION — Vest suite wired through computed signals.
  // Note: discountCode is intentionally excluded — it's validated
  // server-side by the lookup-discount function.
  // ============================================================
  // Build the domain payload of additional attendees (names/emails only when
  // the user has actually filled them). Used for validation and for the
  // submit payload — derived once so both stay consistent.
  const additionalAttendeesPayload = useComputed<Attendee[]>(() =>
    additionalAttendees.value.map((row) => {
      const name = row.nameRevealed ? row.name.trim() : '';
      const email = row.sendConfirmation ? row.email.trim() : '';
      return {
        name: name || undefined,
        email: email || undefined,
      };
    })
  );

  // Not for a gift: the number would be the buyer's, and someone else is coming.
  const textsOffered = offerTexts && !giftPayload.value;
  const texts = useComputed<TextChoices>(() =>
    offerTexts && !giftPayload.value ? textChoices.value : NO_TEXTS
  );
  const wantsTexts = useComputed(
    () => texts.value.reminders || texts.value.review
  );

  const validation = useComputed(() =>
    registrationValidation({
      classId: publicClass.id,
      customerName: customerName.value,
      customerEmail: customerEmail.value,
      customerPhone: customerPhone.value || undefined,
      textReminderOptIn: texts.value.reminders,
      textReviewOptIn: texts.value.review,
      quantity: quantity.value,
      notes: notes.value || undefined,
      additionalAttendees: additionalAttendeesPayload.value,
      gift: giftPayload.value,
      slotStart: isPrivateHours ? selectedSlot.value ?? undefined : undefined,
      groupSize: isPrivateHours ? groupSize.value ?? undefined : undefined,
    })
  );

  // The suite only checks the hour and group size when given, so require
  // them here for a private-hours class.
  const hourError = useComputed(() =>
    isPrivateHours && showValidationErrors.value && !selectedSlot.value
      ? 'Choose an hour for your group'
      : null
  );
  const groupSizeError = useComputed(() => {
    if (!isPrivateHours || !showValidationErrors.value) return null;
    const n = groupSize.value;
    if (!n || n < 1) return 'Tell us roughly how many are coming';
    if (n > publicClass.capacity) {
      return `Groups are up to ${publicClass.capacity} people`;
    }
    return null;
  });

  const errors = useComputed<Record<string, string[]>>(() => {
    if (!showValidationErrors.value) return {};
    return validation.value.getErrors();
  });

  const isValid = useComputed(
    () =>
      validation.value.isValid() &&
      (!isPrivateHours ||
        (!!selectedSlot.value &&
          !!groupSize.value &&
          groupSize.value >= 1 &&
          groupSize.value <= publicClass.capacity))
  );

  const getFieldError = (field: string): string | null => {
    const fieldErrors = errors.value[field];
    return fieldErrors?.[0] ?? null;
  };

  // Tokenize ref from SquareCardForm — a function handle, not state.
  const tokenizeRef = useRef<(() => Promise<CardTokenizeResult>) | null>(null);

  // ============================================================
  // GIFT CARD (#301) — only when `onPreviewGiftCard` is given.
  // ============================================================
  const giftCardsOffered = !!onPreviewGiftCard;
  const giftCardApiRef = useRef<GiftCardFieldApi | null>(null);
  // The SDK hands over the gift card handle once it is up; until then (and
  // when the card form fails, e.g. the hosted-checkout fallback) none is shown.
  const giftCardAvailable = useSignal(false);
  const giftCardStatus = useSignal<GiftCardStatus>({ kind: 'closed' });
  // Every change to the gift card status also bumps React state. The status
  // changes after awaiting Square and the server, and on the live widget
  // (portaled out of Webflow's Shadow DOM) the signal alone once failed to
  // redraw: the card was applied but the page showed the Apply button until a
  // second click. A state update always schedules a render.
  const [, redrawGiftCard] = useReducer((n: number) => n + 1, 0);
  const setGiftCardStatus = useCallback(
    (next: GiftCardStatus) => {
      giftCardStatus.value = next;
      redrawGiftCard();
    },
    [giftCardStatus]
  );
  const giftCardFieldEl = useSignal<HTMLDivElement | null>(null);
  const appliedGiftCard = useComputed(() =>
    giftCardStatus.value.kind === 'applied' ? giftCardStatus.value.preview : null
  );
  const nothingLeftToPay = useComputed(
    () => appliedGiftCard.value !== null && appliedGiftCard.value.leftToPayCents === 0
  );
  // What the card (or wallet) is asked for: the remainder after a gift card,
  // otherwise the full total exactly as before.
  const amountDueCents = useComputed(() =>
    appliedGiftCard.value
      ? appliedGiftCard.value.leftToPayCents
      : costBreakdown.value?.totalCents
  );

  const handleGiftCardRef = useCallback(
    (api: GiftCardFieldApi) => {
      giftCardApiRef.current = api;
      giftCardAvailable.value = true;
    },
    [giftCardAvailable]
  );

  const giftCardFieldRef = useCallback(
    (el: HTMLDivElement | null) => {
      giftCardFieldEl.value = el;
    },
    [giftCardFieldEl]
  );

  // Draw Square's gift card field once its box is on the page. Opening the
  // section mounts the box; removing the gift card unmounts it.
  const giftCardOpen = giftCardStatus.value.kind !== 'closed';
  useEffect(() => {
    const el = giftCardFieldEl.value;
    const api = giftCardApiRef.current;
    if (!giftCardOpen || !el || !api) return;
    api.attach(el).catch((error: unknown) => {
      console.error('[RegistrationCheckoutForm] gift card field failed', error);
      setGiftCardStatus({
        kind: 'error',
        message:
          "We couldn't load the gift card field. Please refresh the page and try again.",
      });
    });
    // oxlint-disable-next-line react/exhaustive-deps
  }, [giftCardOpen, giftCardFieldEl.value]);

  /**
   * Read the card (a fresh token each time) and ask the server what it pays
   * for this order. `quiet` re-checks after the order changed: on failure the
   * gift card is dropped rather than left showing a stale amount.
   */
  const applyGiftCard = useCallback(
    async (qty: number, code: string) => {
      const api = giftCardApiRef.current;
      if (!onPreviewGiftCard || !api) return;
      setGiftCardStatus({ kind: 'applying' });
      try {
        const giftCardNonce = await api.tokenize();
        const preview = await onPreviewGiftCard({
          giftCardNonce,
          classId: publicClass.id,
          quantity: qty,
          discountCode: code.trim() || undefined,
        });
        setGiftCardStatus({ kind: 'applied', preview });
      } catch (error) {
        setGiftCardStatus({
          kind: 'error',
          message: extractGiftCardErrorMessage(error),
        });
      }
    },
    [onPreviewGiftCard, publicClass.id, setGiftCardStatus]
  );
  const applyGiftCardRef = useRef(applyGiftCard);
  applyGiftCardRef.current = applyGiftCard;

  const handleRemoveGiftCard = useCallback(() => {
    setGiftCardStatus({ kind: 'closed' });
    giftCardApiRef.current?.destroy().catch(console.error);
  }, [setGiftCardStatus]);

  const calculateCost = useCallback(
    async (qty: number, typedCode: string) => {
      // Trimmed as it is when submitted: the server looks up the exact code.
      const code = typedCode.trim();
      const request = ++latestPriceRequest.current;
      // An older answer that lands late must not replace a newer one.
      const isStale = (): boolean => request !== latestPriceRequest.current;
      isCalculating.value = true;
      priceFailed.value = false;
      try {
        const result = await onCalculateCost(
          publicClass.id,
          qty,
          code || undefined
        );
        if (isStale()) return;
        costBreakdown.value = result;
        pricedFor.value = { quantity: qty, code };
        // The order changed under an applied gift card: work it out again.
        if (giftCardStatus.peek().kind === 'applied') {
          void applyGiftCardRef.current(qty, code);
        }
      } catch (error) {
        console.error('Failed to calculate cost:', error);
        if (!isStale()) priceFailed.value = true;
      } finally {
        if (!isStale()) {
          isCalculating.value = false;
          // As for the gift card above: the pay button is portaled, so do not
          // leave it on "Updating price" on the strength of a signal alone.
          redrawPrice();
        }
      }
    },
    [
      publicClass.id,
      onCalculateCost,
      isCalculating,
      costBreakdown,
      giftCardStatus,
      priceFailed,
      pricedFor,
    ]
  );

  // Work out the first price as soon as there is someone to show it to. That
  // does not wait for the class details, but on a past class's page this form
  // is hidden, and the server refuses to price a class that has begun.
  const firstPriceAsked = useRef(false);
  useEffect(() => {
    if (firstPriceAsked.current) return;
    if (detailsLoading && !formRef.current?.getClientRects().length) return;
    firstPriceAsked.current = true;
    void calculateCost(quantity.value, '');
    // oxlint-disable-next-line react/exhaustive-deps
  }, [detailsLoading]);

  // The server's HTML can be typed in before React arrives. React keeps the
  // text in the boxes but does not know about it, and would clear it on the
  // next change, so take it over first.
  useLayoutEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const text = (name: string): string =>
      form.querySelector<HTMLInputElement>(`[name="${name}"]`)?.value ?? '';
    const ticked = (selector: string): boolean =>
      form.querySelector<HTMLInputElement>(selector)?.checked ?? false;
    batch(() => {
      if (text('customerName')) customerName.value = text('customerName');
      if (text('customerEmail')) customerEmail.value = text('customerEmail');
      if (text('customerPhone')) {
        customerPhone.value = formatPhoneNumber(text('customerPhone'));
      }
      if (text('notes')) notes.value = text('notes');
      if (text('discountCode')) {
        discountCode.value = text('discountCode').toUpperCase();
      }
      if (ticked('[name="marketingOptIn"]')) marketingOptIn.value = true;
      const reminders = ticked('[name="textReminders"]');
      const review = ticked('[name="textReview"]');
      if (reminders || review) textChoices.value = { reminders, review };
      if (ticked('input[type="radio"][value="gift"]')) {
        giftSeat.value = { ...giftSeat.value, isGift: true };
      }
    });
    // oxlint-disable-next-line react/exhaustive-deps
  }, []);

  const handleAddAttendee = useCallback(() => {
    if (quantity.value >= maxQuantity.value) {
      const max = maxQuantity.value;
      quantityWarning.value = `Only ${max} spot${max === 1 ? '' : 's'} available for this class.`;
      return;
    }
    batch(() => {
      quantityWarning.value = null;
      additionalAttendees.value = [
        ...additionalAttendees.value,
        { nameRevealed: false, sendConfirmation: false, name: '', email: '' },
      ];
    });
    // `quantity` is computed from additionalAttendees.length, so reading it
    // after the batch already reflects the new total — no +1 offset.
    calculateCost(quantity.value, discountCode.value);
  }, [
    additionalAttendees,
    calculateCost,
    discountCode,
    maxQuantity,
    quantity,
    quantityWarning,
  ]);

  const handleRemoveAttendee = useCallback(
    (index: number) => {
      batch(() => {
        quantityWarning.value = null;
        additionalAttendees.value = additionalAttendees.value.filter(
          (_, i) => i !== index
        );
      });
      calculateCost(quantity.value, discountCode.value);
    },
    [additionalAttendees, calculateCost, discountCode, quantity, quantityWarning]
  );

  const handleAttendeeFieldChange = useCallback(
    (index: number, patch: Partial<AttendeeRow>) => {
      additionalAttendees.value = additionalAttendees.value.map((row, i) =>
        i === index ? { ...row, ...patch } : row
      );
    },
    [additionalAttendees]
  );

  const handleApplyDiscount = useCallback(() => {
    const code = discountCode.value.trim();
    if (code) {
      calculateCost(quantity.value, code);
    }
  }, [quantity, discountCode, calculateCost]);

  /**
   * Run the registration API call and onSuccess callback for a given nonce.
   * Assumes the caller has already flipped `isSubmitting` to true and will
   * clear it in their own finally block. Throws on backend error so the
   * caller can map it to `submitError`.
   */
  const performSubmit = useCallback(
    async (nonce: string, paymentMethod: CheckoutPaymentMethod) => {
      const agreementsData = hasRequiredAgreements
        ? Array.from(signedAgreements.value.values())
        : undefined;

      // A fresh gift card token for the charge itself (the one used for the
      // preview may already be spent).
      let giftCardNonce: string | undefined;
      if (appliedGiftCard.value) {
        if (!giftCardApiRef.current) {
          throw new Error('Gift card field not ready. Please try again.');
        }
        giftCardNonce = await giftCardApiRef.current.tokenize();
      }

      const result = await onSubmit({
        classId: publicClass.id,
        customerEmail: customerEmail.value.trim(),
        customerName: customerName.value.trim(),
        customerPhone: customerPhone.value.trim() || undefined,
        marketingOptIn: marketingOptIn.value,
        textReminderOptIn: texts.value.reminders,
        textReviewOptIn: texts.value.review,
        quantity: quantity.value,
        additionalAttendees:
          additionalAttendeesPayload.value.length > 0
            ? additionalAttendeesPayload.value
            : undefined,
        ...(giftPayload.value ? { gift: giftPayload.value } : {}),
        ...(isPrivateHours
          ? {
              slotStart: selectedSlot.value ?? undefined,
              groupSize: groupSize.value ?? undefined,
            }
          : {}),
        discountCode: discountCode.value.trim() || undefined,
        notes: notes.value.trim() || undefined,
        paymentNonce: nonce,
        ...(giftCardNonce ? { giftCardNonce } : {}),
        paymentMethod,
        agreements: agreementsData,
        ...(registerAgain.value ? { registerAgain: true } : {}),
      });

      const paid = result.registration;
      onSuccess({
        confirmationNumber: result.confirmationNumber,
        customerName: customerName.value.trim(),
        customerEmail: customerEmail.value.trim(),
        pricePaidCents: result.registration.pricePaidCents,
        quantity: quantity.value,
        agreementsSigned: result.agreementsSigned,
        slotStart: isPrivateHours ? selectedSlot.value ?? undefined : undefined,
        ...(giftPayload.value
          ? {
              gift: {
                recipientName: giftPayload.value.recipientName,
                sendTo: giftPayload.value.sendTo,
              },
            }
          : {}),
        ...(paid.giftCardLast4 ? { giftCardLast4: paid.giftCardLast4 } : {}),
        ...(paid.giftCardPaidCents ? { giftCardPaidCents: paid.giftCardPaidCents } : {}),
        ...(paid.cardPaidCents ? { cardPaidCents: paid.cardPaidCents } : {}),
        ...(paid.classCertificateCoverCents
          ? { classCertificateCoverCents: paid.classCertificateCoverCents }
          : {}),
      });
    },
    [
      appliedGiftCard,
      customerName,
      customerEmail,
      customerPhone,
      marketingOptIn,
      texts,
      quantity,
      additionalAttendeesPayload,
      giftPayload,
      discountCode,
      notes,
      publicClass.id,
      onSubmit,
      onSuccess,
      hasRequiredAgreements,
      signedAgreements,
    ]
  );

  /**
   * Submit with a nonce that arrived from outside the card form (Google Pay
   * or Apple Pay popup). These flows don't go through `handleSubmit`, so this
   * wrapper handles the validation guard and `isSubmitting` toggle itself.
   */
  const submitWithNonce = useCallback(
    async (
      nonce: string,
      paymentMethod: 'apple_pay' | 'google_pay'
    ): Promise<WalletSubmitOutcome> => {
      if (isSubmitting.value) {
        return { ok: false, message: 'A payment is already in progress.' };
      }

      // The wallet already approved the payment, so a form problem found now
      // must be said out loud: nothing else on the page would show it.
      showValidationErrors.value = true;
      if (!isValid.value || !allAgreementsSigned.value) {
        submitError.value = WALLET_FORM_INCOMPLETE_MESSAGE;
        return { ok: false, message: WALLET_FORM_INCOMPLETE_MESSAGE };
      }
      // Charge only what was approved, never an order changed since.
      if (
        !priceIsCurrent.value ||
        (walletAmountCents.current !== null &&
          walletAmountCents.current !== amountDueCents.value)
      ) {
        submitError.value = WALLET_ORDER_CHANGED_MESSAGE;
        return { ok: false, message: WALLET_ORDER_CHANGED_MESSAGE };
      }

      isSubmitting.value = true;
      submitError.value = null;
      verificationRefused.value = false;

      try {
        await performSubmit(nonce, paymentMethod);
        return { ok: true };
      } catch (error) {
        verificationRefused.value = isVerificationRefused(error);
        const message = checkoutErrorMessage(error);
        submitError.value = message;
        failedPayAttempts.value += 1;
        reportPaymentFailed({
          method: paymentMethod,
          attempt: failedPayAttempts.value,
          message,
        });
        return { ok: false, message };
      } finally {
        isSubmitting.value = false;
      }
    },
    [
      isSubmitting,
      submitError,
      failedPayAttempts,
      showValidationErrors,
      isValid,
      allAgreementsSigned,
      performSubmit,
      priceIsCurrent,
      amountDueCents,
    ]
  );

  // Check the form before the Google Pay sheet opens, so nobody approves a
  // payment the form then refuses to submit.
  const canStartDigitalWallet = useCallback((): boolean => {
    showValidationErrors.value = true;
    return isValid.value && allAgreementsSigned.value;
  }, [showValidationErrors, isValid, allAgreementsSigned]);

  const handleDigitalWalletToken = useCallback(
    (token: string) => {
      // Validate before submitting — if invalid, show errors and surface
      // a message so the user knows why nothing happened after wallet auth.
      showValidationErrors.value = true;
      if (!isValid.value || !allAgreementsSigned.value) {
        submitError.value = WALLET_FORM_INCOMPLETE_MESSAGE;
        return;
      }
      void submitWithNonce(token, 'google_pay');
    },
    [submitWithNonce, showValidationErrors, isValid, allAgreementsSigned, submitError]
  );


  // Google Pay closed with an error (not the buyer cancelling). Without this
  // the sheet just vanishes and the page says nothing.
  const handleDigitalWalletError = useCallback(() => {
    submitError.value = GOOGLE_PAY_FAILED_MESSAGE;
  }, [submitError]);

  const handleSubmit = useCallback(async () => {
    if (isSubmitting.value) return;
    if (giftCardStatus.value.kind === 'applying') return;

    showValidationErrors.value = true;
    if (!isValid.value) return;
    if (!allAgreementsSigned.value) return;

    // Flip the submitting state BEFORE awaiting Square tokenization. The
    // tokenize call can take a noticeable moment, and without this the
    // button stays in its default state until the network round-trip
    // completes, leaving the user wondering whether their click registered.
    isSubmitting.value = true;
    submitError.value = null;
    verificationRefused.value = false;

    try {
      // A gift card covers it all: no card to read.
      if (nothingLeftToPay.value) {
        await performSubmit('', 'gift_card');
        return;
      }

      if (!tokenizeRef.current) {
        submitError.value =
          'Payment form not ready. Please wait and try again.';
        return;
      }

      const { nonce } = await tokenizeRef.current();
      await performSubmit(nonce, 'card');
    } catch (error) {
      verificationRefused.value = isVerificationRefused(error);
      submitError.value = checkoutErrorMessage(error);
      failedPayAttempts.value += 1;
      reportPaymentFailed({
        method: 'card',
        attempt: failedPayAttempts.value,
        message: submitError.value,
      });
    } finally {
      isSubmitting.value = false;
    }
  }, [
    isSubmitting,
    submitError,
    failedPayAttempts,
    showValidationErrors,
    isValid,
    allAgreementsSigned,
    performSubmit,
    nothingLeftToPay,
    giftCardStatus,
  ]);

  /**
   * Hosted-checkout fallback: same validation + data as handleSubmit, but
   * instead of tokenizing a card it reserves the spot server-side and redirects
   * the buyer to Square's hosted checkout page. Used when the embedded card
   * form can't initialize. On success the browser navigates away, so
   * `isSubmitting` is intentionally left set.
   */
  const handleHostedCheckout = useCallback(async () => {
    if (!onHostedCheckout || isSubmitting.value) return;

    showValidationErrors.value = true;
    if (!isValid.value) return;
    if (!allAgreementsSigned.value) return;

    isSubmitting.value = true;
    submitError.value = null;

    try {
      const agreementsData = hasRequiredAgreements
        ? Array.from(signedAgreements.value.values())
        : undefined;

      const { checkoutUrl } = await onHostedCheckout({
        classId: publicClass.id,
        customerEmail: customerEmail.value.trim(),
        customerName: customerName.value.trim(),
        customerPhone: customerPhone.value.trim() || undefined,
        marketingOptIn: marketingOptIn.value,
        textReminderOptIn: texts.value.reminders,
        textReviewOptIn: texts.value.review,
        quantity: quantity.value,
        additionalAttendees:
          additionalAttendeesPayload.value.length > 0
            ? additionalAttendeesPayload.value
            : undefined,
        ...(giftPayload.value ? { gift: giftPayload.value } : {}),
        ...(isPrivateHours
          ? {
              slotStart: selectedSlot.value ?? undefined,
              groupSize: groupSize.value ?? undefined,
            }
          : {}),
        discountCode: discountCode.value.trim() || undefined,
        notes: notes.value.trim() || undefined,
        agreements: agreementsData,
        ...(registerAgain.value ? { registerAgain: true } : {}),
      });

      // Hand the buyer off to Square's hosted page.
      window.location.assign(checkoutUrl);
    } catch (error) {
      submitError.value = extractErrorMessage(error);
      isSubmitting.value = false;
    }
  }, [
    onHostedCheckout,
    isSubmitting,
    submitError,
    showValidationErrors,
    isValid,
    allAgreementsSigned,
    hasRequiredAgreements,
    signedAgreements,
    publicClass.id,
    customerName,
    customerEmail,
    customerPhone,
    marketingOptIn,
    texts,
    quantity,
    additionalAttendeesPayload,
    giftPayload,
    discountCode,
    notes,
  ]);

  // ============================================================
  // APPLE PAY POPUP
  // ============================================================
  // Apple Pay only works in Safari on an Apple device with Wallet set up, so
  // the button is not offered anywhere else (the popup would just say so).
  const canUseApplePay = useMemo((): boolean => canMakeApplePayments(), []);
  // Paying here would be refused (the card form failed, or this browser
  // cannot pass App Check), so Square's hosted page is the way to pay. It
  // takes no gift card, so a buyer who has applied one keeps the card form.
  const payOnHostedCheckout =
    !!onHostedCheckout &&
    (cardInitFailed.value ||
      (browserUnverified.value && !appliedGiftCard.value));
  const showApplePay =
    !!applePayCheckoutUrl &&
    showDigitalWallets &&
    // Depends on the browser, so not in what the server renders.
    !detailsLoading &&
    canUseApplePay &&
    !nothingLeftToPay.value &&
    // The Apple Pay token goes through the same refused endpoint.
    !browserUnverified.value;

  const applePayOrigin = useMemo(() => {
    if (!applePayCheckoutUrl) return null;
    try {
      return new URL(applePayCheckoutUrl).origin;
    } catch {
      return null;
    }
  }, [applePayCheckoutUrl]);

  const handleApplePayClick = useCallback((): void => {
    if (!applePayCheckoutUrl || !costBreakdown.value) return;

    // Validate customer info before opening popup
    showValidationErrors.value = true;
    if (!isValid.value) return;
    if (!allAgreementsSigned.value) return;

    const totalCents = amountDueCents.value ?? costBreakdown.value.totalCents;
    const params = new URLSearchParams({
      amount: String(totalCents),
      applicationId: squareApplicationId,
      locationId: squareLocationId,
      label: publicClass.name,
      origin: window.location.origin,
    });

    const url = `${applePayCheckoutUrl}?${params.toString()}`;
    const width = 440;
    const height = 600;
    const left = Math.round(window.screenX + (window.outerWidth - width) / 2);
    const top = Math.round(window.screenY + (window.outerHeight - height) / 2);

    submitError.value = null;
    walletAmountCents.current = totalCents;
    const opened = window.open(
      url,
      'apple-pay-checkout',
      `width=${width},height=${height},left=${left},top=${top}`
    );
    if (!opened) {
      reportApplePayStep('popup_blocked');
      submitError.value = APPLE_PAY_BLOCKED_MESSAGE;
      return;
    }
    reportApplePayStep('opened');
  }, [
    submitError,
    applePayCheckoutUrl,
    costBreakdown,
    squareApplicationId,
    squareLocationId,
    publicClass.name,
    showValidationErrors,
    isValid,
    allAgreementsSigned,
    amountDueCents,
  ]);

  // Messages from the Apple Pay window. A token is paid for here, and the
  // window is told the outcome: it shows "registered" only when this page
  // says so (see apple-pay-handoff.ts).
  useEffect(() => {
    if (!applePayOrigin) return;

    const handler = (event: MessageEvent): void => {
      if (event.origin !== applePayOrigin) return;
      const message = parseApplePayWindowMessage(event.data);
      if (!message) return;

      if (message.type === APPLE_PAY_MESSAGE.status) {
        reportApplePayStep(message.step);
        return;
      }

      const source = event.source as Window | null;
      const reply = (data: ApplePayPageMessage): void => {
        try {
          source?.postMessage(data, event.origin);
        } catch {
          // The window may already be gone; the page shows the outcome too.
        }
      };
      reportApplePayStep('token_received');
      reply({ type: APPLE_PAY_MESSAGE.received });
      void submitWithNonce(message.token, 'apple_pay').then((outcome) => {
        reportApplePayStep(outcome.ok ? 'registered' : 'failed');
        reply(
          outcome.ok
            ? { type: APPLE_PAY_MESSAGE.result, ok: true }
            : {
                type: APPLE_PAY_MESSAGE.result,
                ok: false,
                message: outcome.message,
              }
        );
      });
    };

    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [applePayOrigin, submitWithNonce]);

  // ============================================================
  // BEFORE PAYING: a current price, and in the short layout moving to a
  // missing answer.
  // ============================================================
  const waiverRef = useRef<HTMLDivElement | null>(null);
  const extraPeopleOpen = useSignal(false);
  const moreOpen = useSignal(false);
  const problemRequests = useSignal(0);

  /** Price the order again if the price on screen is for something else. */
  const refreshPrice = (): void => {
    if (priceIsCurrent.value || isCalculating.value) return;
    void calculateCost(quantity.value, discountCode.value);
  };

  /**
   * Runs before any way of paying. True lets the usual handler carry on. A
   * price for a different order is worked out again before anyone can pay it.
   * In the short layout, a missing answer is also opened and focused.
   */
  const readyToPay = (): boolean => {
    if (detailsLoading) return false;
    showValidationErrors.value = true;
    if (!isValid.value || !allAgreementsSigned.value) {
      if (!isShort) return false;
      const found = validation.value.getErrors();
      batch(() => {
        if ((found['customerPhone'] && !wantsTexts.value) || found['notes']) {
          moreOpen.value = true;
        }
        if (found['additionalAttendees']) extraPeopleOpen.value = true;
        problemRequests.value += 1;
      });
      return false;
    }
    refreshPrice();
    return priceIsCurrent.value;
  };

  // After the press has drawn its errors and opened their section, go to the
  // first one: on a phone it can be well above the pay button.
  const problemRequest = problemRequests.value;
  useEffect(() => {
    const form = formRef.current;
    if (!problemRequest || !form) return;
    const target =
      (hourError.peek()
        ? form.querySelector<HTMLElement>(
            '[aria-labelledby="private-hour-time-label"] button:not(:disabled)'
          )
        : null) ??
      form.querySelector<HTMLElement>('[aria-invalid="true"]') ??
      waiverRef.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }, [problemRequest, hourError]);

  const handlePayPress = (): void => {
    if (readyToPay()) void handleSubmit();
  };
  const handleHostedPress = (): void => {
    if (readyToPay()) void handleHostedCheckout();
  };
  const handleApplePayPress = (): void => {
    if (readyToPay()) handleApplePayClick();
  };
  const beforeGooglePay = (): boolean => {
    if (!readyToPay() || !canStartDigitalWallet()) return false;
    walletAmountCents.current = amountDueCents.value ?? null;
    return true;
  };

  // Paying waits while a gift card is being checked, and while the price is
  // being worked out.
  const payDisabled =
    detailsLoading ||
    isButtonDisabled.value ||
    giftCardStatus.value.kind === 'applying' ||
    isCalculating.value;

  const shortPayLabel = (): string => {
    if (isSubmitting.value) return 'Processing…';
    if (!costBreakdown.value) return 'Pay';
    if (isCalculating.value) return 'Updating price…';
    if (!priceIsCurrent.value) return 'Update price';
    if (nothingLeftToPay.value) return 'Register with gift card';
    return `Pay $${((amountDueCents.value ?? costBreakdown.value.totalCents) / 100).toFixed(2)}`;
  };

  // The full layout's pay buttons say so when the price on them is not for the
  // current order. Null when it is, or before the first price arrives.
  const fullPriceNotice = (): string | null => {
    if (isCalculating.value) {
      return costBreakdown.value ? 'Updating price…' : null;
    }
    // Not asked for yet, so there is nothing to update.
    if (!costBreakdown.value && !priceFailed.value) return null;
    return priceIsCurrent.value ? null : 'Update price';
  };
  const hostedDisabled =
    detailsLoading || isSubmitting.value || (!isShort && isCalculating.value);

  // Bring a payment error to the buyer. It sits beside the pay button, and on
  // a phone the button can still be below the fold after the keyboard closes.
  const submitErrorText = submitError.value;
  useEffect(() => {
    if (!submitErrorText) return;
    payErrorRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }, [submitErrorText, failedPayAttempts.value]);

  // Offered from the second failed payment. Square's hosted page takes no gift
  // card, so it is left out once one is applied.
  const showRepeatFailureHelp =
    failedPayAttempts.value >= 2 &&
    !cardInitFailed.value &&
    // Not the bank: the page itself was refused. Handled on its own below.
    !verificationRefused.value &&
    // Never suggest another card or another way to pay when this one may
    // have gone through.
    !mayAlreadyBePaid(submitErrorText ?? '') &&
    // Not a card problem: the server refused a second registration.
    !isAlreadyRegisteredMessage(submitErrorText ?? '') &&
    !isRegistrationInProgressMessage(submitErrorText ?? '');
  const offerRegisterAgain = isAlreadyRegisteredMessage(submitErrorText ?? '');
  const offerHostedAfterFailure =
    showRepeatFailureHelp && !!onHostedCheckout && !appliedGiftCard.value;
  // Refused by App Check: offer Square's hosted page on the first failure,
  // since another try from this browser will be refused the same way. It
  // takes no gift card, so with one applied the buyer is pointed at their
  // own browser instead.
  const showVerificationHelp =
    verificationRefused.value && !!submitErrorText && !cardInitFailed.value;
  const offerHostedAfterRefusal =
    showVerificationHelp && !!onHostedCheckout && !appliedGiftCard.value;

  // Plain elements with inline styles: inside Webflow this is portaled out of
  // the shadow root with the pay button, where MUI's styles do not reach.
  // After choosing Register again, say plainly what pressing pay will do.
  const registerAgainNote =
    registerAgain.value && !submitErrorText ? (
      <div
        role="status"
        style={{
          marginBottom: 12,
          padding: '12px 14px',
          borderRadius: 8,
          backgroundColor: '#FFF4E5',
          color: '#663C00',
          fontFamily: fonts.body,
          fontSize: 15,
          lineHeight: 1.45,
        }}
      >
        You are registering again with an email that is already signed up for
        this class. Paying now makes a second registration and a second charge.
      </div>
    ) : null;

  const payError = submitErrorText ? (
    <div
      ref={payErrorRef}
      role="alert"
      style={{
        marginBottom: 12,
        padding: '12px 14px',
        borderRadius: 8,
        backgroundColor: '#FDEDED',
        color: '#5F2120',
        fontFamily: fonts.body,
        fontSize: 15,
        lineHeight: 1.45,
      }}
    >
      <div style={{ fontWeight: 600 }}>{submitErrorText}</div>
      {offerRegisterAgain && (
        <div style={{ marginTop: 8 }}>
          <button
            type="button"
            onClick={() => {
              registerAgain.value = true;
              submitError.value = null;
            }}
            style={{
              padding: 0,
              border: 'none',
              background: 'none',
              color: 'inherit',
              font: 'inherit',
              fontWeight: 600,
              textDecoration: 'underline',
              cursor: 'pointer',
            }}
          >
            Register again
          </button>{' '}
          (this is a new registration, and it is paid for separately)
        </div>
      )}
      {showVerificationHelp && (
        <div style={{ marginTop: 8 }} data-testid="verification-refused-help">
          {offerHostedAfterRefusal ? (
            <>
              You can finish on Square&apos;s secure checkout page instead.
              <button
                type="button"
                onClick={handleHostedPress}
                disabled={isSubmitting.value}
                style={{
                  display: 'block',
                  width: '100%',
                  marginTop: 10,
                  padding: '12px 20px',
                  fontSize: 16,
                  fontWeight: 600,
                  fontFamily: fonts.button,
                  color: '#D5D6C8',
                  backgroundColor: isSubmitting.value ? '#8a7b6e' : '#4A3728',
                  border: 'none',
                  borderRadius: 8,
                  cursor: isSubmitting.value ? 'not-allowed' : 'pointer',
                  opacity: isSubmitting.value ? 0.7 : 1,
                }}
              >
                {isSubmitting.value
                  ? 'Redirecting…'
                  : 'Continue to secure checkout →'}
              </button>
            </>
          ) : (
            <>
              If you opened this page from Facebook or Instagram, open it in
              Safari or Chrome instead and try again.
            </>
          )}
        </div>
      )}
      {showRepeatFailureHelp && (
        <div style={{ marginTop: 8 }}>
          Still not going through? Your bank may be blocking the charge. A
          quick call to the number on the back of your card usually clears it,
          or you can try a different card.
          {offerHostedAfterFailure && (
            <>
              {' '}
              You can also{' '}
              <button
                type="button"
                onClick={handleHostedPress}
                disabled={isSubmitting.value}
                style={{
                  padding: 0,
                  border: 'none',
                  background: 'none',
                  color: 'inherit',
                  font: 'inherit',
                  fontWeight: 600,
                  textDecoration: 'underline',
                  cursor: isSubmitting.value ? 'not-allowed' : 'pointer',
                }}
              >
                pay on Square&apos;s checkout page instead
              </button>
              .
            </>
          )}
        </div>
      )}
    </div>
  ) : null;

  const form = (
    <Box
      ref={formRef}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: 3,
        ...(isShort ? { color: 'text.primary' } : {}),
        ...(detailsLoading ? floatLabelsWithoutScript : {}),
      }}
    >
      {isFull.value && (
        <Alert severity="warning">
          This class is full. Registration is not available at this time.
        </Alert>
      )}
      {isPrivateHours && (
        <PrivateHourPicker
          days={hourDays}
          selectedDay={selectedDay.value}
          selectedStart={selectedSlot.value}
          onSelectDay={(key) => {
            selectedDay.value = key;
            selectedSlot.value = null;
            waitlistSlot.value = null;
          }}
          onSelectStart={(start) => {
            selectedSlot.value = start;
            waitlistSlot.value = null;
          }}
          onSelectBooked={
            onJoinHourWaitlist
              ? (start) => {
                  waitlistSlot.value = start;
                  waitlistStatus.value = { kind: 'idle' };
                }
              : undefined
          }
          waitlistStart={waitlistSlot.value}
          error={hourError.value}
        >
          {waitlistSlot.value && onJoinHourWaitlist && (
            <HourWaitlistForm
              dayLabel={waitlistDay?.label ?? ''}
              hourLabel={
                waitlistDay?.hours.find((h) => h.start === waitlistSlot.value)
                  ?.label ?? ''
              }
              email={waitlistEmail.value}
              onEmailChange={(v) => (waitlistEmail.value = v)}
              status={waitlistStatus.value}
              onJoin={async () => {
                const slot = waitlistSlot.value;
                const email = waitlistEmail.value.trim();
                if (!slot) return;
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                  waitlistStatus.value = {
                    kind: 'error',
                    message: 'Please enter a valid email.',
                  };
                  return;
                }
                waitlistStatus.value = { kind: 'sending' };
                try {
                  const res = await onJoinHourWaitlist(slot, email);
                  waitlistStatus.value = { kind: 'joined', already: !res.added };
                } catch (err) {
                  waitlistStatus.value = {
                    kind: 'error',
                    message: extractErrorMessage(err),
                  };
                }
              }}
            />
          )}
        </PrivateHourPicker>
      )}
      {canGiveSeat && (
        <GiftSeatFields
          values={giftSeat.value}
          onChange={(change) => {
            giftSeat.value = { ...giftSeat.value, ...change };
            // "Register again" was about the person named before.
            registerAgain.value = false;
          }}
          errors={{
            recipientName: getFieldError('giftRecipientName'),
            recipientEmail: getFieldError('giftRecipientEmail'),
            message: getFieldError('giftMessage'),
          }}
          disabled={isSubmitting.value}
        />
      )}
      {isShort ? (
        <>
          <ShortRegistrationFields
            isGift={!!giftPayload.value}
            name={customerName.value}
            nameError={getFieldError('customerName')}
            onNameChange={(v) => (customerName.value = v)}
            email={customerEmail.value}
            emailError={getFieldError('customerEmail')}
            onEmailChange={(v) => {
              customerEmail.value = v;
              registerAgain.value = false;
            }}
            group={
              isPrivateHours
                ? {
                    size: groupSize.value,
                    max: publicClass.capacity,
                    error: groupSizeError.value,
                    onChange: (n) => (groupSize.value = n),
                  }
                : undefined
            }
            quantity={quantity.value}
            maxQuantity={maxQuantity.value}
            seatsLeft={publicClass.spotsRemaining}
            onAddPerson={handleAddAttendee}
            onRemovePerson={() =>
              handleRemoveAttendee(additionalAttendees.value.length - 1)
            }
            extraPeople={additionalAttendees.value.map((row) => ({
              name: row.name,
              email: row.email,
              nameError:
                showValidationErrors.value && row.name.trim().length >= 100
                  ? 'Name must be less than 100 characters'
                  : null,
              emailError:
                showValidationErrors.value &&
                row.email.trim() &&
                !EMAIL_REGEX.test(row.email.trim())
                  ? 'Please enter a valid email address'
                  : null,
            }))}
            // An email here means a confirmation, so it also sets the flag
            // that is a checkbox in the full layout.
            onExtraPersonChange={(index, { name, email }) =>
              handleAttendeeFieldChange(index, {
                ...(name !== undefined ? { name, nameRevealed: true } : {}),
                ...(email !== undefined
                  ? { email, sendConfirmation: true }
                  : {}),
              })
            }
            extraPeopleOpen={extraPeopleOpen.value}
            onToggleExtraPeople={() =>
              (extraPeopleOpen.value = !extraPeopleOpen.value)
            }
            moreOpen={moreOpen.value}
            onToggleMore={() => (moreOpen.value = !moreOpen.value)}
            discountCode={discountCode.value}
            onDiscountCodeChange={(v) => (discountCode.value = v.toUpperCase())}
            onApplyDiscount={handleApplyDiscount}
            onDiscountBlur={refreshPrice}
            discountMessage={
              !priceIsCurrent.value || !pricedFor.value?.code
                ? null
                : discountApplied.value
                  ? {
                      kind: 'applied',
                      text: `${costBreakdown.value?.discountDescription ?? 'Discount'} applied.`,
                    }
                  : {
                      kind: 'notApplied',
                      text: "That code didn't change the price. Check it and try again.",
                    }
            }
            marketingOptIn={marketingOptIn.value}
            onMarketingOptInChange={(v) => (marketingOptIn.value = v)}
            offerTexts={textsOffered}
            texts={texts.value}
            onTextsChange={(v) => (textChoices.value = v)}
            phone={customerPhone.value}
            phoneError={getFieldError('customerPhone')}
            onPhoneChange={(v) => (customerPhone.value = formatPhoneNumber(v))}
            note={notes.value}
            noteError={getFieldError('notes')}
            onNoteChange={(v) => (notes.value = v)}
            pricing={isCalculating.value}
            locked={isSubmitting.value}
          />
          <ShortCostLines
            cost={costBreakdown.value}
            updating={isCalculating.value}
            failed={priceFailed.value}
            onRetry={refreshPrice}
            forGroup={isPrivateHours}
          />
        </>
      ) : (
        <>
          {/* Customer Info Section */}
          <Box>
            <Typography variant="h6" gutterBottom>
              {giftPayload.value ? 'About you' : 'Your Information'}
            </Typography>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <TextField
                label="Full Name"
                name="customerName"
                autoComplete="name"
                // A blank one tells CSS whether the box is empty.
                placeholder=" "
                value={customerName.value}
                onChange={(e) => (customerName.value = e.target.value)}
                error={!!getFieldError('customerName')}
                helperText={getFieldError('customerName')}
                required
                fullWidth
              />
              <Box>
                <TextField
                  label="Email Address"
                  type="email"
                  name="customerEmail"
                  autoComplete="email"
                  placeholder=" "
                  value={customerEmail.value}
                  onChange={(e) => {
                    customerEmail.value = e.target.value;
                    registerAgain.value = false;
                  }}
                  error={!!getFieldError('customerEmail')}
                  helperText={
                    getFieldError('customerEmail') ||
                    (giftPayload.value
                      ? 'For your receipt and the card to print'
                      : 'Confirmation will be sent to this address')
                  }
                  required
                  fullWidth
                />
                <EmailTypoHint
                  email={customerEmail.value}
                  onAccept={(corrected) => {
                    customerEmail.value = corrected;
                    registerAgain.value = false;
                  }}
                />
              </Box>
              <MarketingOptIn
                checked={marketingOptIn.value}
                onChange={(v) => (marketingOptIn.value = v)}
              />
              {textsOffered && (
                <TextOptIn
                  value={textChoices.value}
                  onChange={(v) => (textChoices.value = v)}
                />
              )}
              <TextField
                label={
                  wantsTexts.value ? 'Mobile Number' : 'Phone Number (optional)'
                }
                required={wantsTexts.value}
                type="tel"
                name="customerPhone"
                autoComplete="tel"
                value={customerPhone.value}
                onChange={(e) =>
                  (customerPhone.value = formatPhoneNumber(e.target.value))
                }
                error={!!getFieldError('customerPhone')}
                helperText={getFieldError('customerPhone')}
                fullWidth
                placeholder="(304) 555-1234"
              />
              <TextField
                label="Notes (optional)"
                name="notes"
                value={notes.value}
                onChange={(e) => (notes.value = e.target.value)}
                multiline
                rows={2}
                fullWidth
                placeholder="Dietary restrictions, accessibility needs, etc."
                error={!!getFieldError('notes')}
                helperText={getFieldError('notes')}
              />
            </Box>
          </Box>
          {/* Private hours: one booking for the whole group */}
          {isPrivateHours && (
            <Box>
              <Typography variant="h6" gutterBottom>
                How many in your group?
              </Typography>
              <TextField
                label={`People, up to ${publicClass.capacity}`}
                type="number"
                value={groupSize.value ?? ''}
                onChange={(e) => {
                  const n = parseInt(e.target.value, 10);
                  groupSize.value = Number.isNaN(n) ? null : n;
                }}
                error={!!groupSizeError.value}
                helperText={groupSizeError.value || 'A rough count is fine.'}
                slotProps={{ htmlInput: { min: 1, max: publicClass.capacity, step: 1 } }}
                sx={{ width: 200 }}
              />
            </Box>
          )}
          {/* Additional Attendees Section */}
          {!isPrivateHours && (
          <Box>
            <Typography variant="h6" gutterBottom>
              {giftPayload.value
                ? `Is anyone coming with ${giftPayload.value.recipientName || 'them'}?`
                : 'Anyone else coming with you?'}
            </Typography>
            <Typography
              variant="body2"
              sx={{ color: 'text.secondary', mb: 1 }}
            >
              {isFull.value
                ? 'No spots available.'
                : `${publicClass.spotsRemaining} spot${publicClass.spotsRemaining === 1 ? '' : 's'} available — register up to ${maxQuantity.value} ${maxQuantity.value === 1 ? 'person' : 'people'} total.`}
            </Typography>

            {additionalAttendees.value.map((attendee, index) => {
              const displayLabel =
                attendee.nameRevealed && attendee.name.trim()
                  ? attendee.name
                  : `Additional Person #${index + 1}`;
              const emailLooksInvalid =
                attendee.sendConfirmation &&
                attendee.email.length > 0 &&
                !EMAIL_REGEX.test(attendee.email);
              return (
                <Box
                  key={index}
                  sx={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1,
                    p: 2,
                    mb: 1,
                    border: '1px solid',
                    borderColor: 'divider',
                    borderRadius: 1,
                  }}
                >
                  <Box
                    sx={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <Typography sx={{ fontWeight: 500 }}>{displayLabel}</Typography>
                    <IconButton
                      size="small"
                      aria-label={`Remove additional person ${index + 1}`}
                      disabled={isSubmitting.value}
                      onClick={() => handleRemoveAttendee(index)}
                    >
                      <CloseIcon fontSize="small" />
                    </IconButton>
                  </Box>

                  {attendee.nameRevealed ? (
                    <TextField
                      label="Name"
                      size="small"
                      value={attendee.name}
                      onChange={(e) =>
                        handleAttendeeFieldChange(index, { name: e.target.value })
                      }
                      fullWidth
                    />
                  ) : (
                    <Link
                      component="button"
                      type="button"
                      variant="body2"
                      underline="hover"
                      onClick={() =>
                        handleAttendeeFieldChange(index, { nameRevealed: true })
                      }
                      sx={{ alignSelf: 'flex-start' }}
                    >
                      Update name
                    </Link>
                  )}

                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={attendee.sendConfirmation}
                        onChange={(e) =>
                          handleAttendeeFieldChange(index, {
                            sendConfirmation: e.target.checked,
                          })
                        }
                      />
                    }
                    label="Send them a confirmation email"
                  />

                  {attendee.sendConfirmation && (
                    <TextField
                      label="Their email address"
                      type="email"
                      size="small"
                      value={attendee.email}
                      onChange={(e) =>
                        handleAttendeeFieldChange(index, { email: e.target.value })
                      }
                      fullWidth
                      error={showValidationErrors.value && emailLooksInvalid}
                      helperText={
                        showValidationErrors.value && emailLooksInvalid
                          ? 'Please enter a valid email address'
                          : "We'll send them class details — no payment info."
                      }
                    />
                  )}
                </Box>
              );
            })}

            <Button
              variant="outlined"
              startIcon={<AddIcon />}
              onClick={handleAddAttendee}
              disabled={
                isSubmitting.value ||
                isFull.value ||
                quantity.value >= maxQuantity.value
              }
              sx={{ mt: 1 }}
            >
              Add another person
            </Button>

            {quantityWarning.value && (
              <Alert severity="warning" sx={{ mt: 1 }}>
                {quantityWarning.value}
              </Alert>
            )}
          </Box>
          )}
          {/* Discount Code Section */}
          <Box>
            <Typography variant="h6" gutterBottom>
              Discount Code
            </Typography>
            <Box sx={{ display: 'flex', gap: 1 }}>
              <TextField
                label="Enter code"
                name="discountCode"
                placeholder=" "
                value={discountCode.value}
                onChange={(e) =>
                  (discountCode.value = e.target.value.toUpperCase())
                }
                // Priced on leaving too, in case Apply is never pressed.
                onBlur={refreshPrice}
                disabled={isSubmitting.value}
                size="small"
                sx={{ flex: 1 }}
                slotProps={{
                  htmlInput: { style: { fontFamily: 'monospace' } }
                }}
              />
              <Button
                variant="outlined"
                onClick={handleApplyDiscount}
                disabled={
                  isSubmitting.value ||
                  isCalculating.value ||
                  !discountCode.value.trim()
                }
              >
                {isCalculating.value ? <CircularProgress size={20} /> : 'Apply'}
              </Button>
            </Box>
            {discountApplied.value &&
              costBreakdown.value?.discountDescription &&
              pricedFor.value?.code === discountCode.value.trim() && (
                <Alert severity="success" sx={{ mt: 1 }}>
                  {costBreakdown.value.discountDescription} applied!
                </Alert>
              )}
          </Box>
          {/* Cost Summary — every number (including quantity and per-item
              price) comes from the server response so the line item and
              totals can't silently disagree. */}
          {priceFailed.value ? (
            <Alert
              severity="error"
              action={
                <Button color="inherit" size="small" onClick={refreshPrice}>
                  Try again
                </Button>
              }
            >
              We couldn&apos;t load the price. Check your connection and try
              again.
            </Alert>
          ) : costBreakdown.value ? (
            <Box
              aria-busy={isCalculating.value}
              sx={{ opacity: priceIsCurrent.value ? 1 : 0.5 }}
            >
              <CostSummary cost={costBreakdown.value} />
            </Box>
          ) : (
            <Skeleton
              variant="rounded"
              height={150}
              aria-busy="true"
              data-testid="price-loading"
            />
          )}
        </>
      )}
      {/* Required Agreements Section */}
      {hasRequiredAgreements && (
        <Box
          ref={waiverRef}
          tabIndex={isShort ? -1 : undefined}
          sx={isShort ? { outline: 'none' } : undefined}
        >
          <Typography variant="h6" gutterBottom>
            {requiredAgreements.length === 1
              ? 'Sign Waiver'
              : `Sign Waivers (${signedAgreements.value.size}/${requiredAgreements.length})`}
          </Typography>

          {requiredAgreements.map((agreement, index) => {
            const isSigned = signedAgreements.value.has(agreement.templateId);
            const isActive = currentAgreementIndex.value === index;

            if (isSigned) {
              return (
                <Alert
                  key={agreement.templateId}
                  severity="success"
                  icon={<CheckCircleOutlineIcon />}
                  sx={{ mb: 2 }}
                >
                  {agreement.templateName} — Signed
                </Alert>
              );
            }

            if (!isActive) {
              return (
                <Alert
                  key={agreement.templateId}
                  severity="info"
                  sx={{ mb: 2 }}
                >
                  {agreement.templateName} — Pending
                </Alert>
              );
            }

            return (
              <Box key={agreement.templateId} sx={{ mb: 2 }}>
                <SigningForm
                  templateName={agreement.templateName}
                  sections={agreement.sections}
                  supportsMinor={agreement.supportsMinor}
                  signerName={customerName.value}
                  signerEmail={customerEmail.value}
                  className={publicClass.name}
                  onSubmit={async (signingData) => {
                    const newMap = new Map(signedAgreements.value);
                    newMap.set(agreement.templateId, {
                      templateId: agreement.templateId,
                      signatureData: signingData.signatureData,
                      printedName: signingData.printedName,
                      mediaReleaseChoice: signingData.mediaReleaseChoice,
                      isMinor: signingData.isMinor,
                      minorName: signingData.minorName,
                      guardianName: signingData.guardianName,
                      guardianSignatureData: signingData.guardianSignatureData,
                    });
                    signedAgreements.value = newMap;

                    // Advance to next unsigned agreement
                    const nextIndex = requiredAgreements.findIndex(
                      (a, i) => i > index && !newMap.has(a.templateId)
                    );
                    if (nextIndex !== -1) {
                      currentAgreementIndex.value = nextIndex;
                    }
                  }}
                />
              </Box>
            );
          })}

          {!allAgreementsSigned.value && !customerName.value.trim() && (
            <Alert severity="info" sx={{ mb: 2 }}>
              Please fill in your name and email above before signing.
            </Alert>
          )}
        </Box>
      )}
      {/* Payment Section */}
      <Box>
        <Typography variant="h6" gutterBottom>
          Payment
        </Typography>

        {/* A private group's deadline depends on its hour: none until picked. */}
        <FreeCancellationNote
          variant="checkout"
          deadline={
            isPrivateHours && !selectedSlot.value
              ? undefined
              : freeCancellationUntil(
                  {
                    sessions: publicClass.sessions,
                    slotStart: isPrivateHours
                      ? selectedSlot.value ?? undefined
                      : undefined,
                  },
                  new Date()
                )
          }
        />

        {showApplePay && (
          <button
            type="button"
            onClick={handleApplePayPress}
            disabled={payDisabled}
            style={{
              backgroundColor: '#000',
              color: '#fff',
              borderRadius: WALLET_BUTTON_RADIUS,
              height: WALLET_BUTTON_HEIGHT,
              padding: '0 24px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '100%',
              fontSize: 16,
              fontWeight: 600,
              border: 'none',
              cursor: payDisabled ? 'not-allowed' : 'pointer',
              opacity: payDisabled ? 0.7 : 1,
              // Apple Pay HIG: button text uses the system font, not brand fonts.
              fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
              letterSpacing: '0.02em',
              marginBottom: 8,
            }}
          >
            {'\uF8FF'} Pay with Apple Pay
          </button>
        )}

        <SquareCardForm
          applicationId={squareApplicationId}
          locationId={squareLocationId}
          // No `env` — Square SDK environment follows the App ID prefix,
          // decoupled from the data backend.
          totalCents={
            appliedGiftCard.value && amountDueCents.value
              ? amountDueCents.value
              : costBreakdown.value?.totalCents
          }
          showDigitalWallets={showDigitalWallets}
          {...(giftCardsOffered
            ? {
                enableGiftCard: true,
                onGiftCardRef: handleGiftCardRef,
              }
            : {})}
          // Hidden when a gift card pays it all, or when the hosted page is
          // the way to pay (a card box beside it would only be refused).
          cardHidden={
            (giftCardsOffered && nothingLeftToPay.value) ||
            (payOnHostedCheckout && !cardInitFailed.value)
          }
          hasOtherWallet={showApplePay}
          onReady={() => (isCardReady.value = true)}
          onInitError={() => (cardInitFailed.value = true)}
          // When we can offer the hosted-checkout fallback, hide SquareCardForm's
          // own error alert + empty card box so the buyer sees just the
          // "Continue to secure checkout" button, not a scary error beside it.
          suppressInitError={!!onHostedCheckout}
          onTokenizeRef={(fn) => {
            tokenizeRef.current = fn;
          }}
          onDigitalWalletToken={handleDigitalWalletToken}
          beforeDigitalWallet={beforeGooglePay}
          onDigitalWalletError={handleDigitalWalletError}
          afterCardContent={
            payOnHostedCheckout ? (
              // Paying here can't work: the card form couldn't initialize
              // (e.g. Safari ITP), or this browser can't pass App Check. Lead
              // with Square's hosted checkout, worded as the normal way to
              // pay, instead of a pay button that would fail.
              (<Box data-testid="hosted-checkout-primary">
                {registerAgainNote}
                {payError}
                <Typography
                  variant="body2"
                  sx={{ mb: 1.5, color: 'text.secondary' }}
                >
                  Continue to our secure checkout page to finish your payment.
                </Typography>
                {giftCardsOffered && browserUnverified.value && (
                  <Typography
                    variant="body2"
                    sx={{ mb: 1.5, color: 'text.secondary' }}
                  >
                    Paying with a gift card? Open this page in Safari or Chrome
                    to use it.
                  </Typography>
                )}
                <button
                  type="button"
                  onClick={handleHostedPress}
                  disabled={hostedDisabled}
                  style={isShort ? shortMainButtonStyle(isSubmitting.value) : {
                    width: '100%',
                    padding: '14px 24px',
                    fontSize: '16px',
                    fontWeight: 600,
                    fontFamily: fonts.button,
                    color: '#D5D6C8',
                    backgroundColor: hostedDisabled ? '#8a7b6e' : '#4A3728',
                    border: 'none',
                    borderRadius: '8px',
                    cursor: hostedDisabled ? 'not-allowed' : 'pointer',
                    opacity: hostedDisabled ? 0.7 : 1,
                    transition: 'background-color 0.2s, opacity 0.2s',
                    letterSpacing: '0.02em',
                  }}
                >
                  {isSubmitting.value
                    ? 'Redirecting…'
                    : isShort
                      ? 'Continue to secure checkout'
                      : fullPriceNotice() ??
                        `Continue to secure checkout${costBreakdown.value ? ` — $${(costBreakdown.value.totalCents / 100).toFixed(2)}` : ''} →`}
                </button>
              </Box>)
            ) : (
              <>
              {giftCardsOffered && giftCardAvailable.value && (
                <GiftCardSection
                  status={giftCardStatus.value}
                  short={isShort}
                  onOpen={() => setGiftCardStatus({ kind: 'open' })}
                  onApply={() =>
                    applyGiftCard(quantity.value, discountCode.value)
                  }
                  onRemove={handleRemoveGiftCard}
                  fieldRef={giftCardFieldRef}
                  disabled={isSubmitting.value}
                />
              )}
              {registerAgainNote}
              {payError}
              {isShort && !allAgreementsSigned.value && (
                <p style={shortPayNoteStyle}>Sign the waiver above to pay.</p>
              )}
              <button
                type="button"
                onClick={handlePayPress}
                disabled={payDisabled}
                style={isShort ? shortMainButtonStyle(payDisabled) : {
                  width: '100%',
                  padding: '14px 24px',
                  fontSize: '16px',
                  fontWeight: 600,
                  fontFamily: fonts.button,
                  color: '#D5D6C8',
                  backgroundColor: payDisabled ? '#8a7b6e' : '#4A3728',
                  border: 'none',
                  borderRadius: '8px',
                  cursor: payDisabled ? 'not-allowed' : 'pointer',
                  opacity: payDisabled ? 0.7 : 1,
                  transition: 'background-color 0.2s, opacity 0.2s',
                  letterSpacing: '0.02em',
                }}
              >
                {isShort
                  ? shortPayLabel()
                  : isSubmitting.value
                  ? 'Processing...'
                  : fullPriceNotice() ?? (nothingLeftToPay.value
                    ? 'Register with gift card'
                    : appliedGiftCard.value
                      ? `Register & Pay $${(appliedGiftCard.value.leftToPayCents / 100).toFixed(2)}`
                      : `Register & Pay ${costBreakdown.value ? `$${(costBreakdown.value.totalCents / 100).toFixed(2)}` : ''}`)}
              </button>
              </>
            )
          }
        />
      </Box>
    </Box>
  );

  return isShort ? (
    <ThemeProvider theme={shortFormTheme}>{form}</ThemeProvider>
  ) : (
    form
  );
}

/**
 * MUI moves a box's label out of the way with JavaScript. Until that arrives,
 * the same in CSS, so early typing does not land on top of the label.
 */
const typedOrFocused =
  '& .MuiTextField-root:is(:focus-within, :has(input:not(:placeholder-shown), textarea:not([aria-hidden], :placeholder-shown)))';
const floatLabelsWithoutScript = {
  [`${typedOrFocused} .MuiInputLabel-root`]: {
    transform: 'translate(14px, -9px) scale(0.75)',
    maxWidth: 'calc(133% - 32px)',
  },
  [`${typedOrFocused} .MuiOutlinedInput-notchedOutline legend`]: {
    maxWidth: '100%',
  },
  // The hint sits where the label is, until the label moves.
  '& .MuiTextField-root:not(:focus-within) .MuiInputBase-input::placeholder': {
    opacity: 0,
  },
} as const;

/** Inline for the same reason as the pay button it sits above. */
const shortPayNoteStyle = {
  margin: '0 0 12px',
  fontFamily: fonts.body,
  fontSize: 15,
  color: shortFormTokens.muted,
} as const;

/**
 * Whether this browser can pay with Apple Pay at all: Safari, on an Apple
 * device with Wallet set up. Domain registration is not checked here (the
 * popup on the admin app is the registered domain), only the device.
 */
function canMakeApplePayments(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const session = (
      window as unknown as { ApplePaySession?: { canMakePayments(): boolean } }
    ).ApplePaySession;
    return !!session && session.canMakePayments();
  } catch {
    return false;
  }
}
