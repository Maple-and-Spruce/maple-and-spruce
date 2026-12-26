/**
 * The customer's class confirmation email, whichever way they paid.
 *
 * Three paths confirm a class registration: the in-page card checkout
 * (`createRegistration`), the hosted-checkout fallback (a Square Payment Link,
 * confirmed by `processPosSale` when Square reports the payment) and an
 * in-store POS sale (also `processPosSale`). All three send the same
 * `registration-confirmation` mail, with the same data and the same `.ics`,
 * from here.
 *
 * Square retries webhooks, and a Firestore trigger can run twice, so a payment
 * must never send two confirmations. Each mail document gets a fixed id from
 * `idempotencyKey` and is written with `create()`: a second write for the same
 * key loses to the first and is dropped.
 */
import { getDb, isAlreadyExists } from '@maple/firebase/database';
import {
  cancelPageUrl,
  formatFreeCancellationDeadline,
  formatPrivateHour,
  formatSessions,
  freeCancellationUntil,
  isPrivateHoursClass,
  classCalendarEntries,
  googleCalendarUrl,
  outlookCalendarUrl,
  type Attendee,
  type Class,
  type RegistrationGift,
} from '@maple/ts/domain';
import { isE2ETestEmail } from './email.utility';

interface CalendarLink {
  label: string;
  google: string;
  outlook: string;
}

export interface RegistrationConfirmationInput {
  /**
   * Unique per confirmed purchase: the registration id, or for a POS sale the
   * payment and line item. The mail documents are named after it.
   */
  idempotencyKey: string;
  classEntity: Pick<
    Class,
    | 'name'
    | 'sessions'
    | 'durationMinutes'
    | 'location'
    | 'format'
    | 'materialsIncluded'
    | 'whatToBring'
  >;
  /** May be missing on a POS sale; the email then greets "Hi there". */
  customerName?: string;
  customerEmail: string;
  quantity: number;
  confirmationNumber: string;
  /** Private hours: the hour booked (ISO string or Date). */
  slotStart?: string | Date;
  additionalAttendees?: Attendee[];
  /**
   * The first seat is a gift. The buyer's email says so and links to the
   * printable card; the recipient is emailed only if the buyer chose that.
   */
  gift?: Pick<RegistrationGift, 'recipientName' | 'recipientEmail' | 'message' | 'sendTo'> & {
    printUrl?: string;
  };
  subtotalCents: number;
  taxRatePercent: number;
  taxAmountCents: number;
  amountPaidCents: number;
  receiptUrl?: string | null;
  /** Gift card checkout (#301). Last 4 only, never the full number. */
  giftCard?: {
    last4: string;
    paidCents: number;
    cardPaidCents: number;
    classCertificateCoverCents?: number | null;
  };
  agreementsSigned?: boolean;
  waiverUrl?: string;
  referral?: { code: string; expires: string; percent: number };
  /**
   * Show "Free cancellation until …" with a link to the website's cancel
   * page, while that date is still ahead. Web checkouts only: the cancel page
   * finds web registrations, not register sales.
   */
  offerFreeCancellation?: boolean;
}

export interface RegistrationConfirmationResult {
  /** Mail documents written by this call (0 when skipped or already sent). */
  queued: number;
}

const formatCurrency = (cents: number): string =>
  `$${(cents / 100).toFixed(2)}`;

function classDateLine(
  classEntity: RegistrationConfirmationInput['classEntity'],
  slotStart: string | Date | undefined
): string {
  // A private hour: the one hour this group booked, not every hour.
  if (slotStart && isPrivateHoursClass(classEntity)) {
    return formatPrivateHour(
      slotStart instanceof Date ? slotStart.toISOString() : slotStart,
      classEntity.durationMinutes
    );
  }
  const { dateDisplay, timeDisplay } = formatSessions(
    classEntity.sessions,
    'America/New_York'
  );
  return timeDisplay && timeDisplay !== 'Varies'
    ? `${dateDisplay} · ${timeDisplay}`
    : dateDisplay;
}

function classDurationLine(minutes: number): string {
  if (minutes < 60) return `${minutes} minutes`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours} hour${hours > 1 ? 's' : ''}${rest ? ` ${rest} min` : ''}`;
}

/** Write one mail doc under a fixed id. False if that id was already sent. */
async function createMailOnce(
  docId: string,
  mail: Record<string, unknown>
): Promise<boolean> {
  try {
    await getDb().collection('mail').doc(docId).create(mail);
    return true;
  } catch (err) {
    if (isAlreadyExists(err)) {
      console.log(`[registration-confirmation] ${docId} already queued`);
      return false;
    }
    throw err;
  }
}

/**
 * Queue the registrant's confirmation and one class-details email per
 * additional attendee who gave an address.
 *
 * Never throws: the registration is paid for, and a mail failure must not
 * undo it or make a trigger retry the whole sale. Failures are logged.
 */
export async function queueRegistrationConfirmation(
  input: RegistrationConfirmationInput
): Promise<RegistrationConfirmationResult> {
  const email = input.customerEmail?.trim();
  if (!email) return { queued: 0 };
  // The registration E2E suite runs against dev, whose mail extension
  // delivers for real; its `.test` recipients would only bounce.
  if (isE2ETestEmail(email)) {
    console.log(
      `Skipping confirmation email queue for E2E test recipient ${email}`
    );
    return { queued: 0 };
  }

  let queued = 0;
  try {
    const { classEntity } = input;
    const classDate = classDateLine(classEntity, input.slotStart);
    const classDuration = classDurationLine(classEntity.durationMinutes);
    const classLocation = classEntity.location || 'Maple & Spruce';
    // Only while it is ahead: a booking inside the two weeks gets no
    // cancellation line at all.
    const cancelDeadline = input.offerFreeCancellation
      ? freeCancellationUntil(
          { sessions: classEntity.sessions, slotStart: input.slotStart },
          new Date()
        )
      : undefined;

    // Google / Outlook links per session. No .ics attachment: iCloud's
    // filter has rejected a confirmation carrying one, and calendar
    // attachments are a common phishing vehicle that filters distrust.
    // A failure here must not cost the buyer their confirmation email.
    let calendarLinks: CalendarLink[] | undefined;
    try {
      const entries = classCalendarEntries({
        name: classEntity.name,
        sessions: classEntity.sessions ?? [],
        durationMinutes: classEntity.durationMinutes,
        location: classEntity.location,
        confirmationNumber: input.confirmationNumber,
        // A private hour is the one hour booked, not every open hour.
        slotStart:
          input.slotStart && isPrivateHoursClass(classEntity)
            ? input.slotStart
            : undefined,
      });
      calendarLinks =
        entries.length > 0
          ? entries.map((entry, i) => ({
              label:
                entries.length > 1 ? `Session ${i + 1}` : 'Your class',
              google: googleCalendarUrl(entry),
              outlook: outlookCalendarUrl(entry),
            }))
          : undefined;
    } catch (calendarError) {
      console.error('Failed to build confirmation calendar links:', calendarError);
    }

    // Attendees with an email get their own confirmation; those without
    // become a "remind your N friends" prompt to the registrant.
    const additionalAttendees = input.additionalAttendees ?? [];
    const attendeesWithEmail = additionalAttendees.filter(
      (a) => a.email && a.email.trim().length > 0
    );
    const extrasWithoutEmailCount =
      additionalAttendees.length - attendeesWithEmail.length;

    const customerName = input.customerName?.trim() || undefined;
    const { gift } = input;
    const giftEmail =
      gift?.sendTo === 'recipient' ? gift.recipientEmail?.trim() || undefined : undefined;

    // Full roster: whoever has the first seat (the purchaser, or who a gift is
    // for), then each attendee they entered.
    const attendees = [
      gift
        ? { name: gift.recipientName, email: giftEmail }
        : { name: customerName, email },
      ...additionalAttendees
        .map((a) => ({
          name: a.name?.trim() || undefined,
          email: a.email?.trim() || undefined,
        }))
        .filter((a) => a.name || a.email),
    ];

    const { giftCard, referral } = input;
    const sent = await createMailOnce(
      `registration-confirmation-${input.idempotencyKey}`,
      {
        to: email,
        template: {
          name: 'registration-confirmation',
          data: {
            customerName: customerName ?? 'there',
            className: classEntity.name,
            classDate,
            classDuration,
            classLocation,
            calendarLinks,
            confirmationNumber: input.confirmationNumber,
            freeCancellationUntil: cancelDeadline
              ? formatFreeCancellationDeadline(cancelDeadline)
              : undefined,
            cancelUrl: cancelDeadline
              ? cancelPageUrl(input.confirmationNumber)
              : undefined,
            subtotal: formatCurrency(input.subtotalCents),
            taxRate: input.taxRatePercent,
            taxAmount: formatCurrency(input.taxAmountCents),
            amountPaid: formatCurrency(input.amountPaidCents),
            ...(giftCard && {
              giftCardLast4: giftCard.last4,
              giftCardPaid: formatCurrency(giftCard.paidCents),
              cardPaid:
                giftCard.cardPaidCents > 0
                  ? formatCurrency(giftCard.cardPaidCents)
                  : undefined,
              classCertificateCover: giftCard.classCertificateCoverCents
                ? formatCurrency(giftCard.classCertificateCoverCents)
                : undefined,
            }),
            quantity: input.quantity,
            // A sandbox receipt link is useless to the buyer.
            receiptUrl: input.receiptUrl?.includes('squareupsandbox.com')
              ? undefined
              : input.receiptUrl ?? undefined,
            materialsIncluded: classEntity.materialsIncluded,
            whatToBring: classEntity.whatToBring,
            agreementsSigned: input.agreementsSigned || undefined,
            waiverUrl: input.waiverUrl,
            referralCode: referral?.code,
            referralExpires: referral?.expires,
            referralPercent: referral?.percent,
            extrasWithoutEmailCount:
              extrasWithoutEmailCount > 0 ? extrasWithoutEmailCount : undefined,
            extrasWithoutEmailNoun:
              extrasWithoutEmailCount === 1 ? 'friend' : 'friends',
            attendees,
            ...(gift && {
              giftFor: gift.recipientName,
              giftPrintUrl: gift.printUrl,
              giftEmailedTo: giftEmail,
            }),
          },
        },
      }
    );
    if (!sent) return { queued: 0 };
    queued++;

    // Per-attendee confirmation emails (class details only, no payment). A
    // gift's recipient gets the same one, with the buyer's note, when the buyer
    // asked us to tell them.
    const classDetails = [
      ...attendeesWithEmail.map((attendee, index) => ({
        ...attendee,
        id: `attendee-${index}`,
        extra: {},
      })),
      ...(gift && giftEmail
        ? [
            {
              name: gift.recipientName,
              email: giftEmail,
              id: 'gift',
              extra: { isGift: true, giftMessage: gift.message, waiverUrl: input.waiverUrl },
            },
          ]
        : []),
    ];
    for (const attendee of classDetails) {
      try {
        const attendeeSent = await createMailOnce(
          `registration-confirmation-${input.idempotencyKey}-${attendee.id}`,
          {
            to: attendee.email?.trim(),
                template: {
              name: 'registration-confirmation-attendee',
              data: {
                attendeeName: attendee.name?.trim() || undefined,
                registrantName: customerName,
                className: classEntity.name,
                classDate,
                classDuration,
                classLocation,
                calendarLinks,
                materialsIncluded: classEntity.materialsIncluded,
                whatToBring: classEntity.whatToBring,
                ...attendee.extra,
              },
            },
          }
        );
        if (attendeeSent) queued++;
      } catch (attendeeEmailError) {
        console.error(
          `Failed to queue attendee confirmation email ${attendee.id}:`,
          attendeeEmailError
        );
      }
    }
  } catch (emailError) {
    console.error('Failed to queue confirmation email:', emailError);
  }
  return { queued };
}
