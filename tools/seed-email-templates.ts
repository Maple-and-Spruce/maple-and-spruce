/**
 * Seed script for email templates used by the Firebase Trigger Email extension.
 *
 * Writes Handlebars templates to the `email-templates` Firestore collection.
 * Each document contains a `subject` and `html` field with Handlebars syntax.
 *
 * Usage:
 *   npx tsx tools/seed-email-templates.ts          # seeds dev project
 *   npx tsx tools/seed-email-templates.ts --prod    # seeds prod project
 *   npx tsx tools/seed-email-templates.ts --only=gift-card,gift-card-purchase-confirmation
 */

import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const isProd = process.argv.includes('--prod');

/** `--only=a,b` loads just those templates and leaves the rest as they are. */
const onlyArg = process.argv.find((arg) => arg.startsWith('--only='));
const only = onlyArg?.slice('--only='.length).split(',').filter(Boolean);

const projectId = isProd ? 'maple-and-spruce' : 'maple-and-spruce-dev';

console.log(`Seeding email templates to project: ${projectId}`);

// Uses Application Default Credentials (run `gcloud auth application-default login` first)
const app = initializeApp({ projectId });
const db = getFirestore(app);

// ---------------------------------------------------------------------------
// Shared styles
// ---------------------------------------------------------------------------

const styles = `
  body { margin: 0; padding: 0; background-color: #D5D6C8; font-family: Georgia, 'Times New Roman', serif; }
  .wrapper { max-width: 600px; margin: 0 auto; background-color: #ffffff; }
  .header { background-color: #4A3728; padding: 32px 24px; text-align: center; }
  .header h1 { color: #D5D6C8; margin: 0; font-size: 24px; font-weight: normal; letter-spacing: 1px; }
  .content { padding: 32px 24px; color: #7A7A6E; font-size: 16px; line-height: 1.6; }
  .content h2 { color: #4A3728; font-size: 20px; margin-top: 0; }
  .detail-table { width: 100%; border-collapse: collapse; margin: 16px 0 24px; }
  .detail-table td { padding: 8px 0; vertical-align: top; color: #7A7A6E; }
  .detail-table .label { font-weight: bold; color: #4A3728; width: 160px; }
  .highlight-box { background-color: #f5f5f0; border-left: 4px solid #6B7B5E; padding: 16px; margin: 24px 0; }
  .footer { background-color: #f5f5f0; padding: 24px; text-align: center; color: #7A7A6E; font-size: 14px; line-height: 1.5; }
  .footer a { color: #6B7B5E; }
  @media only screen and (max-width: 620px) {
    .wrapper { width: 100% !important; }
    .content { padding: 24px 16px !important; }
    .header { padding: 24px 16px !important; }
  }
`;

// ---------------------------------------------------------------------------
// Template: registration-confirmation
// ---------------------------------------------------------------------------

const registrationConfirmationSubject =
  '{{#if giftFor}}{{giftFor}} has a seat in {{className}}{{else}}Your registration for {{className}} is confirmed!{{/if}}';

const registrationConfirmationHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Registration Confirmation</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Maple &amp; Spruce Folk Arts</h1>
  </div>
  <div class="content">
    {{#if giftFor}}
    <h2>{{giftFor}}'s seat is saved</h2>
    <p>Hi {{customerName}},</p>
    <p>Thank you for giving a class! {{#if giftEmailedTo}}We emailed {{giftFor}} at {{giftEmailedTo}} to tell them.{{else}}We have not told {{giftFor}}, so it is yours to share.{{/if}}</p>
    {{#if giftPrintUrl}}
    <p style="text-align: center; margin: 24px 0 8px;"><a href="{{giftPrintUrl}}" style="display: inline-block; background-color: #56664A; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 999px; font-weight: bold;">Print their card</a></p>
    <p style="text-align: center; font-size: 14px;">It has your names, your message and the class date.</p>
    {{/if}}
    {{else}}
    <h2>You're registered!</h2>
    <p>Hi {{customerName}},</p>
    <p>Thank you for registering. We're excited to have you join us!</p>
    {{/if}}

    <table class="detail-table">
      <tr>
        <td class="label">Class</td>
        <td>{{className}}</td>
      </tr>
      <tr>
        <td class="label">Date</td>
        <td>{{classDate}}</td>
      </tr>
      <tr>
        <td class="label">Duration</td>
        <td>{{classDuration}}</td>
      </tr>
      <tr>
        <td class="label">Location</td>
        <td>{{classLocation}}</td>
      </tr>
      <tr>
        <td class="label">Subtotal</td>
        <td>{{subtotal}}</td>
      </tr>
      {{#if classCertificateCover}}
      <tr>
        <td class="label">Class voucher covers</td>
        <td>&minus;{{classCertificateCover}}</td>
      </tr>
      {{/if}}
      <tr>
        <td class="label">WV Sales Tax ({{taxRate}}%)</td>
        <td>{{taxAmount}}</td>
      </tr>
      <tr>
        <td class="label">Total Paid</td>
        <td><strong>{{amountPaid}}</strong></td>
      </tr>
      {{#if giftCardPaid}}
      <tr>
        <td class="label">Gift card{{#if giftCardLast4}} ending {{giftCardLast4}}{{/if}}</td>
        <td>{{giftCardPaid}}</td>
      </tr>
      {{/if}}
      {{#if cardPaid}}
      <tr>
        <td class="label">Paid by card</td>
        <td>{{cardPaid}}</td>
      </tr>
      {{/if}}
      <tr>
        <td class="label">Confirmation #</td>
        <td>{{confirmationNumber}}</td>
      </tr>
    </table>

    {{#if attendees}}
    <h3 style="color: #4A3728; font-size: 18px; margin: 24px 0 8px;">Registered attendees</h3>
    <table class="detail-table">
      {{#each attendees}}
      <tr>
        <td class="label">{{#if name}}{{name}}{{else}}(no name){{/if}}</td>
        <td>{{#if email}}{{email}}{{else}}<span style="color: #999;">no email provided</span>{{/if}}</td>
      </tr>
      {{/each}}
    </table>
    {{/if}}

    {{#if receiptUrl}}
    <p><a href="{{receiptUrl}}" style="color: #6B7B5E; font-weight: bold;">View Payment Receipt</a></p>
    {{/if}}

    {{#if calendarLinks}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">Add to your calendar</strong><br>
      {{#each calendarLinks}}
      <p style="margin: 8px 0;">{{label}}:
        <a href="{{google}}" style="color: #6B7B5E; font-weight: bold;">Google</a> &middot;
        <a href="{{outlook}}" style="color: #6B7B5E; font-weight: bold;">Outlook</a></p>
      {{/each}}
    </div>
    {{/if}}

    {{#if materialsIncluded}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">Materials Included</strong><br>
      {{materialsIncluded}}
    </div>
    {{/if}}

    {{#if whatToBring}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">What to Bring</strong><br>
      {{whatToBring}}
    </div>
    {{/if}}

    {{#if agreementsSigned}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">Waiver Signed &#10003;</strong><br>
      <p>Your class waiver has been signed and recorded. No further action is needed.</p>
    </div>
    {{/if}}

    {{#if waiverUrl}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">Action Required: {{#if giftFor}}{{giftFor}} needs to sign a waiver{{else}}Sign Your Waiver{{/if}}</strong><br>
      <p>{{#if giftFor}}{{giftFor}} needs to sign this before class{{#if giftEmailedTo}}, and we sent it to them too{{else}}. Please send them this link once they know{{/if}}.{{else}}Please review and sign your class waiver before attending. This is required for participation.{{/if}}</p>
      <p style="text-align: center; margin: 12px 0 4px;">
        <a href="{{waiverUrl}}" style="display: inline-block; background-color: #6B7B5E; color: #ffffff; padding: 10px 28px; text-decoration: none; border-radius: 4px; font-weight: bold;">Sign Waiver</a>
      </p>
    </div>
    {{/if}}

    {{#if extrasWithoutEmailCount}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">Don't forget to remind your {{extrasWithoutEmailNoun}}!</strong><br>
      <p>You registered {{extrasWithoutEmailCount}} additional {{extrasWithoutEmailNoun}} without an email — they won't get a confirmation from us, so be sure to share the class date and details with them.</p>
    </div>
    {{/if}}

    {{#if referralCode}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">Bring a friend &#8212; share this code</strong><br>
      <p>We'd love to have a friend join you. Share this single-use code and they'll get <strong>{{referralPercent}}% off</strong> their first registration:</p>
      <p style="text-align: center; margin: 12px 0;">
        <span style="display: inline-block; background-color: #ffffff; border: 2px dashed #6B7B5E; color: #4A3728; font-family: 'Courier New', monospace; font-size: 18px; font-weight: bold; letter-spacing: 2px; padding: 10px 20px; border-radius: 4px;">{{referralCode}}</span>
      </p>
      <p style="font-size: 14px; color: #7A7A6E; text-align: center;">Valid for one use, expires {{referralExpires}}.</p>
    </div>
    {{/if}}

    <p>If you have any questions, please reach out at
      <a href="mailto:katie@mapleandsprucefolkarts.com" style="color: #6B7B5E;">katie@mapleandsprucefolkarts.com</a>,
      call us at <a href="tel:+13043144506" style="color: #6B7B5E;">304-314-4506</a>,
      or visit our <a href="https://mapleandsprucefolkarts.com/contact" style="color: #6B7B5E;">contact page</a>.</p>

    {{#if freeCancellationUntil}}
    <p style="font-size: 14px; color: #7A7A6E;">
      <strong style="color: #4A3728;">Free cancellation until {{freeCancellationUntil}}.</strong>
      If your plans change before then, <a href="{{cancelUrl}}" style="color: #6B7B5E;">cancel online</a>
      or email Katie with your confirmation number, and we will refund you in full.
    </p>
    {{/if}}
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Maple &amp; Spruce Folk Arts</strong><br>
    Morgantown, WV<br>
    <a href="mailto:katie@mapleandsprucefolkarts.com">katie@mapleandsprucefolkarts.com</a> | <a href="tel:+13043144506">304-314-4506</a><br>
    <a href="https://mapleandsprucefolkarts.com">mapleandsprucefolkarts.com</a>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: registration-cancelled
//
// Sent when a customer cancels on the website's cancel page and it is done:
// refunded in full, or nothing was paid (then there is no refundAmount).
// ---------------------------------------------------------------------------

const registrationCancelledSubject =
  'Your registration for {{className}} has been cancelled';

const registrationCancelledHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Registration Cancelled</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Maple &amp; Spruce Folk Arts</h1>
  </div>
  <div class="content">
    <h2>Cancellation Confirmed</h2>
    <p>Hi {{customerName}},</p>
    <p>Your registration has been cancelled. Here are the details:</p>

    <table class="detail-table">
      <tr>
        <td class="label">Class</td>
        <td>{{className}}</td>
      </tr>
      <tr>
        <td class="label">Date</td>
        <td>{{classDate}}</td>
      </tr>
      <tr>
        <td class="label">Confirmation #</td>
        <td>{{confirmationNumber}}</td>
      </tr>
    </table>

    {{#if refundAmount}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">Refund: {{refundAmount}}</strong><br>
      {{#if cardRefund}}{{cardRefund}} is on its way back to the card you paid with. It usually takes 5 to 10 business days to show.{{/if}}
      {{#if giftCardRefund}}{{giftCardRefund}} is going back on your gift card.{{/if}}
    </div>
    {{/if}}

    {{#if receiptUrl}}
    <p><a href="{{receiptUrl}}" style="color: #6B7B5E;">View Original Payment Receipt</a></p>
    {{/if}}

    <p>If you have any questions about your refund or would like to register for a future class,
      please reach out at
      <a href="mailto:katie@mapleandsprucefolkarts.com" style="color: #6B7B5E;">katie@mapleandsprucefolkarts.com</a>,
      call us at <a href="tel:+13043144506" style="color: #6B7B5E;">304-314-4506</a>,
      or visit our <a href="https://mapleandsprucefolkarts.com/contact" style="color: #6B7B5E;">contact page</a>.</p>
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Maple &amp; Spruce Folk Arts</strong><br>
    Morgantown, WV<br>
    <a href="mailto:katie@mapleandsprucefolkarts.com">katie@mapleandsprucefolkarts.com</a> | <a href="tel:+13043144506">304-314-4506</a><br>
    <a href="https://mapleandsprucefolkarts.com">mapleandsprucefolkarts.com</a>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: registration-cancellation-requested
//
// Sent to the customer when they cancel on the website's cancel page, before
// the free cancellation date, but it has to be finished by hand. Nothing has
// been cancelled yet: Katie cancels and refunds it on the roster.
// ---------------------------------------------------------------------------

const registrationCancellationRequestedSubject =
  'We got your cancellation request for {{className}}';

const registrationCancellationRequestedHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Cancellation request received</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Maple &amp; Spruce Folk Arts</h1>
  </div>
  <div class="content">
    <h2>We got your request</h2>
    <p>Hi {{customerName}},</p>
    <p>You asked to cancel your registration before the free cancellation date
      ({{freeCancellationUntil}}), so you will get a full refund. Katie will cancel it
      and send you a confirmation when the refund is on its way.</p>

    <table class="detail-table">
      <tr>
        <td class="label">Class</td>
        <td>{{className}}</td>
      </tr>
      {{#if classDate}}
      <tr>
        <td class="label">Date</td>
        <td>{{classDate}}</td>
      </tr>
      {{/if}}
      <tr>
        <td class="label">Confirmation #</td>
        <td>{{confirmationNumber}}</td>
      </tr>
    </table>

    <p>Changed your mind, or have a question? Reply to this email or reach Katie at
      <a href="mailto:katie@mapleandsprucefolkarts.com" style="color: #6B7B5E;">katie@mapleandsprucefolkarts.com</a>
      or <a href="tel:+13043144506" style="color: #6B7B5E;">304-314-4506</a>.</p>
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Maple &amp; Spruce Folk Arts</strong><br>
    Morgantown, WV<br>
    <a href="mailto:katie@mapleandsprucefolkarts.com">katie@mapleandsprucefolkarts.com</a> | <a href="tel:+13043144506">304-314-4506</a><br>
    <a href="https://mapleandsprucefolkarts.com">mapleandsprucefolkarts.com</a>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: registration-cancellation-request-staff
//
// To ADMIN_ALERT_EMAIL (Katie) when a customer asks to cancel before the free
// cancellation date. The same request is on the Home Inbox.
// ---------------------------------------------------------------------------

const registrationCancellationRequestStaffSubject =
  'Cancellation request: {{className}} ({{confirmationNumber}})';

const registrationCancellationRequestStaffHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Cancellation request</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="content">
    <h2>Someone asked to cancel</h2>
    <p>{{customerName}} asked to cancel on the website before the free cancellation
      date ({{freeCancellationUntil}}), so they are owed a full refund.</p>
    {{#if reason}}
    <p><strong>Why it needs you:</strong> {{reason}}</p>
    {{/if}}
    {{#if refundedSoFar}}
    <p>{{refundedSoFar}} already went back. Only the rest is left to refund.</p>
    {{/if}}

    <table class="detail-table">
      <tr>
        <td class="label">Class</td>
        <td>{{className}}</td>
      </tr>
      {{#if classDate}}
      <tr>
        <td class="label">Date</td>
        <td>{{classDate}}</td>
      </tr>
      {{/if}}
      <tr>
        <td class="label">Confirmation #</td>
        <td>{{confirmationNumber}}</td>
      </tr>
      <tr>
        <td class="label">Email</td>
        <td>{{customerEmail}}</td>
      </tr>
      <tr>
        <td class="label">Spots</td>
        <td>{{quantity}}</td>
      </tr>
      <tr>
        <td class="label">Paid</td>
        <td>{{amountPaid}}</td>
      </tr>
    </table>

    {{#if rosterUrl}}
    <p><a href="{{rosterUrl}}" style="display: inline-block; background-color: #6B7B5E; color: #ffffff; padding: 12px 32px; text-decoration: none; border-radius: 4px; font-weight: bold;">Open the class roster</a></p>
    {{/if}}
    <p style="font-size: 14px; color: #7A7A6E;">Cancel the registration on the roster to refund it.
      They have already been told the request reached us.</p>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: registration-cancelled-online-staff
//
// To ADMIN_ALERT_EMAIL (Katie) after a customer cancelled online and it is
// done. For information only.
// ---------------------------------------------------------------------------

const registrationCancelledOnlineStaffSubject =
  'Cancelled online: {{className}} ({{confirmationNumber}})';

const registrationCancelledOnlineStaffHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Registration cancelled online</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="content">
    <h2>A customer cancelled online</h2>
    <p>{{customerName}} cancelled on the website before the free cancellation date.
      {{#if refundAmount}}{{refundAmount}} was refunded automatically.{{else}}Nothing was paid, so there was nothing to refund.{{/if}}</p>
    <p><strong>Nothing for you to do.</strong> The seat is open again.</p>

    <table class="detail-table">
      <tr>
        <td class="label">Class</td>
        <td>{{className}}</td>
      </tr>
      {{#if classDate}}
      <tr>
        <td class="label">Date</td>
        <td>{{classDate}}</td>
      </tr>
      {{/if}}
      <tr>
        <td class="label">Confirmation #</td>
        <td>{{confirmationNumber}}</td>
      </tr>
      <tr>
        <td class="label">Email</td>
        <td>{{customerEmail}}</td>
      </tr>
      <tr>
        <td class="label">Spots</td>
        <td>{{quantity}}</td>
      </tr>
    </table>

    {{#if rosterUrl}}
    <p><a href="{{rosterUrl}}" style="display: inline-block; background-color: #6B7B5E; color: #ffffff; padding: 12px 32px; text-decoration: none; border-radius: 4px; font-weight: bold;">Open the class roster</a></p>
    {{/if}}
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: registration-confirmation-attendee
//
// Sent to additional attendees on a multi-person registration when the
// registrant supplied their email. Class details only — no payment info,
// no receipt, no referral code. The registrant gets the receipt-bearing
// confirmation; this email tells the attendee that someone signed them up
// so they don't show up confused on class day.
// ---------------------------------------------------------------------------

const registrationConfirmationAttendeeSubject =
  '{{#if isGift}}{{registrantName}} saved you a seat in {{className}}{{else}}{{registrantName}} signed you up for {{className}}{{/if}}';

const registrationConfirmationAttendeeHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>You've been registered for a class</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Maple &amp; Spruce Folk Arts</h1>
  </div>
  <div class="content">
    <h2>{{#if isGift}}{{registrantName}} saved you a seat!{{else}}You're registered!{{/if}}</h2>
    <p>{{#if attendeeName}}Hi {{attendeeName}},{{else}}Hello,{{/if}}</p>
    {{#if giftMessage}}<p style="color: #4A3728; font-size: 18px; font-style: italic; white-space: pre-line;">{{giftMessage}}</p>{{/if}}
    {{#if isGift}}<p><strong>{{registrantName}}</strong> is giving you a class: <strong>{{className}}</strong>. It is all paid for. Just come!</p>{{else}}
    <p><strong>{{registrantName}}</strong> signed you up for <strong>{{className}}</strong>. We're excited to have you join us! No action is needed on your end &mdash; they've already taken care of payment.</p>{{/if}}

    <table class="detail-table">
      <tr>
        <td class="label">Class</td>
        <td>{{className}}</td>
      </tr>
      <tr>
        <td class="label">Date</td>
        <td>{{classDate}}</td>
      </tr>
      <tr>
        <td class="label">Duration</td>
        <td>{{classDuration}}</td>
      </tr>
      <tr>
        <td class="label">Location</td>
        <td>{{classLocation}}</td>
      </tr>
    </table>

    {{#if calendarLinks}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">Add to your calendar</strong><br>
      {{#each calendarLinks}}
      <p style="margin: 8px 0;">{{label}}:
        <a href="{{google}}" style="color: #6B7B5E; font-weight: bold;">Google</a> &middot;
        <a href="{{outlook}}" style="color: #6B7B5E; font-weight: bold;">Outlook</a></p>
      {{/each}}
    </div>
    {{/if}}

    {{#if waiverUrl}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">Please sign your waiver before class</strong><br>
      <p style="text-align: center; margin: 12px 0 4px;"><a href="{{waiverUrl}}" style="display: inline-block; background-color: #56664A; color: #ffffff; padding: 10px 28px; text-decoration: none; border-radius: 4px; font-weight: bold;">Sign Waiver</a></p>
    </div>
    {{/if}}

    {{#if materialsIncluded}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">Materials Included</strong><br>
      {{materialsIncluded}}
    </div>
    {{/if}}

    {{#if whatToBring}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">What to Bring</strong><br>
      {{whatToBring}}
    </div>
    {{/if}}

    <p>If you have any questions, please reach out at
      <a href="mailto:katie@mapleandsprucefolkarts.com" style="color: #6B7B5E;">katie@mapleandsprucefolkarts.com</a>,
      call us at <a href="tel:+13043144506" style="color: #6B7B5E;">304-314-4506</a>,
      or visit our <a href="https://mapleandsprucefolkarts.com/contact" style="color: #6B7B5E;">contact page</a>.</p>

    <p style="font-size: 14px; color: #999;">
      For payment questions or refunds, please contact {{registrantName}} directly &mdash; they hold the receipt for this registration.
    </p>
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Maple &amp; Spruce Folk Arts</strong><br>
    Morgantown, WV<br>
    <a href="mailto:katie@mapleandsprucefolkarts.com">katie@mapleandsprucefolkarts.com</a> | <a href="tel:+13043144506">304-314-4506</a><br>
    <a href="https://mapleandsprucefolkarts.com">mapleandsprucefolkarts.com</a>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: class-reminder
//
// Day-of reminder email sent by `sendClassReminders` (scheduled, 8am ET) to
// every paid registrant whose class meets that day. Transactional under
// CAN-SPAM (relationship message), so no unsubscribe link and nothing
// promotional; the Google review link is in class-follow-up. Physical address
// is shown in the footer for legitimacy.
// ---------------------------------------------------------------------------

const classReminderSubject =
  'Reminder: {{className}} today at Maple & Spruce';

const classReminderHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Class Reminder</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Maple &amp; Spruce Folk Arts</h1>
  </div>
  <div class="content">
    <h2>{{#if giftFor}}{{giftFor}}'s class is today{{else}}See you today!{{/if}}</h2>
    <p>Hi {{customerName}},</p>
    <p>Just a friendly reminder that {{#if giftFor}}{{giftFor}}'s{{else}}your{{/if}} <strong>{{className}}</strong> class at Maple &amp; Spruce is today.{{#if giftFor}} Please make sure they know the time.{{/if}}</p>

    <table class="detail-table">
      <tr>
        <td class="label">When</td>
        <td>{{classStartTime}}, {{classDate}}</td>
      </tr>
      <tr>
        <td class="label">Where</td>
        <td>{{classLocation}}</td>
      </tr>
      {{#if instructorName}}
      <tr>
        <td class="label">Instructor</td>
        <td>{{instructorName}}</td>
      </tr>
      {{/if}}
    </table>

    <p>If you need to make any changes, please reply to this email or call us at
      <a href="tel:+13043144506" style="color: #6B7B5E;">304-314-4506</a>.</p>

    <p>See you soon!<br>The Maple &amp; Spruce team</p>
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Maple &amp; Spruce Folk Arts Collective</strong><br>
    688 Beulah Rd, Morgantown, WV 26508<br>
    <a href="mailto:katie@mapleandsprucefolkarts.com">katie@mapleandsprucefolkarts.com</a> | <a href="tel:+13043144506">304-314-4506</a><br>
    <a href="https://mapleandsprucefolkarts.com">mapleandsprucefolkarts.com</a>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: class-follow-up
//
// Sent by `sendClassReminders` the morning after a registration's last
// session. Everyone gets the same review request: Google forbids asking only
// happy customers. It is promotional, so it carries an opt-out link.
// ---------------------------------------------------------------------------

const classFollowUpSubject = 'How was {{{className}}}?';

const classFollowUpHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Thanks for coming</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Maple &amp; Spruce Folk Arts</h1>
  </div>
  <div class="content">
    <h2>Thanks for coming!</h2>
    <p>Hi {{customerName}},</p>
    <p>We hope you enjoyed <strong>{{className}}</strong>. A quick Google review helps other people in Morgantown find us.</p>
    <p style="text-align: center; margin: 20px 0;">
      <a href="{{googleReviewUrl}}" style="display: inline-block; background-color: #56664A; color: #ffffff; padding: 12px 32px; text-decoration: none; border-radius: 4px; font-weight: bold;">Leave a review</a>
    </p>
    <p>Have a question or a suggestion? Just reply to this email.</p>
    {{#if newsletterUrl}}
    <p><a href="{{newsletterUrl}}" style="color: #56664A;">Get new classes by email</a>, every 1 to 2 weeks.</p>
    {{/if}}
    <p>The Maple &amp; Spruce team</p>
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Maple &amp; Spruce Folk Arts Collective</strong><br>
    688 Beulah Rd, Morgantown, WV 26508<br>
    <a href="https://mapleandsprucefolkarts.com">mapleandsprucefolkarts.com</a>
    <p style="margin: 16px 0 0;">You got this because you took a class with us.<br>
      <a href="{{optOutUrl}}">Stop these emails</a></p>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: class-spot-available
//
// Broadcast notification sent to everyone on a class waitlist when a spot
// opens (registration cancelled/refunded). Generic — does not assume the
// recipient is the only one notified — so the body says "a spot has
// opened" rather than "the spot is yours".
// ---------------------------------------------------------------------------

const classSpotAvailableSubject =
  'A spot opened in {{className}}';

const classSpotAvailableHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>A Spot Opened</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Maple &amp; Spruce Folk Arts</h1>
  </div>
  <div class="content">
    <h2>A spot just opened up!</h2>
    <p>You asked us to let you know if a spot opened in
      <strong>{{className}}</strong> on {{classDate}} — and one just did.</p>

    <div class="highlight-box">
      <strong style="color: #4A3728;">First come, first served</strong><br>
      <p>We're emailing everyone who joined this waitlist, so the spot
        will go to whoever registers first. If you're still interested,
        head over to the class page and grab it now.</p>
      <p style="text-align: center; margin: 16px 0;">
        <a href="{{classUrl}}" style="display: inline-block; background-color: #6B7B5E; color: #ffffff; padding: 12px 32px; text-decoration: none; border-radius: 4px; font-weight: bold;">Register Now</a>
      </p>
    </div>

    <p style="font-size: 14px; color: #999;">
      If the link doesn't work, copy and paste this URL into your browser:<br>
      <a href="{{classUrl}}" style="color: #6B7B5E; word-break: break-all;">{{classUrl}}</a>
    </p>

    <p>If you have any questions, please reach out at
      <a href="mailto:katie@mapleandsprucefolkarts.com" style="color: #6B7B5E;">katie@mapleandsprucefolkarts.com</a>,
      call us at <a href="tel:+13043144506" style="color: #6B7B5E;">304-314-4506</a>,
      or visit our <a href="https://mapleandsprucefolkarts.com/contact" style="color: #6B7B5E;">contact page</a>.</p>
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Maple &amp; Spruce Folk Arts</strong><br>
    Morgantown, WV<br>
    <a href="mailto:katie@mapleandsprucefolkarts.com">katie@mapleandsprucefolkarts.com</a> | <a href="tel:+13043144506">304-314-4506</a><br>
    <a href="https://mapleandsprucefolkarts.com">mapleandsprucefolkarts.com</a>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: waitlist-follow-up
//
// Tells someone who joined a class waitlist about open classes in the same
// category. Katie sends it from the portal. The words come from
// `waitlistFollowUpEmail` in the domain library, so the portal's preview and
// the email cannot drift apart; this only lays them out. It is marketing, so
// it carries the studio's street address and a working opt-out link.
// ---------------------------------------------------------------------------

const waitlistFollowUpSubject = '{{{subject}}}';

const waitlistFollowUpHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Open Classes</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Maple &amp; Spruce Folk Arts</h1>
  </div>
  <div class="content">
    <h2>{{heading}}</h2>
    <p>{{intro}}</p>

    {{#each offers}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">{{this.name}}</strong><br>
      {{this.when}}<br>
      {{this.price}}
      <p style="margin: 12px 0 0;">
        <a href="{{this.url}}" style="display: inline-block; background-color: #56664A; color: #ffffff; padding: 10px 24px; text-decoration: none; border-radius: 4px; font-weight: bold;">See the class</a>
      </p>
    </div>
    {{/each}}

    <p>{{closing}}</p>
    <p>Questions? Write to
      <a href="mailto:katie@mapleandsprucefolkarts.com" style="color: #56664A;">katie@mapleandsprucefolkarts.com</a>
      or call <a href="tel:+13043144506" style="color: #56664A;">304-314-4506</a>.</p>
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Maple &amp; Spruce Folk Arts</strong><br>
    688 Beulah Rd, Morgantown, WV 26508<br>
    <a href="https://mapleandsprucefolkarts.com">mapleandsprucefolkarts.com</a>
    <p style="margin: 16px 0 0;">{{reason}}<br>
      <a href="{{optOutUrl}}">Stop these emails</a></p>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: agreement-signing-request
// ---------------------------------------------------------------------------

const agreementSigningRequestSubject =
  'Action Required: Please sign your {{templateName}}';

const agreementSigningRequestHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Agreement Signing Request</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Maple &amp; Spruce Folk Arts</h1>
  </div>
  <div class="content">
    <h2>Please Sign Your Agreement</h2>
    <p>Hi {{signerName}},</p>
    <p>We need you to review and sign the <strong>{{templateName}}</strong> before your visit.</p>

    <div class="highlight-box">
      <strong style="color: #4A3728;">Sign Your Agreement</strong><br>
      <p>Please click the link below to review and sign your agreement. You'll need to provide your signature electronically.</p>
      <p style="text-align: center; margin: 16px 0;">
        <a href="{{signingUrl}}" style="display: inline-block; background-color: #6B7B5E; color: #ffffff; padding: 12px 32px; text-decoration: none; border-radius: 4px; font-weight: bold;">Review &amp; Sign Agreement</a>
      </p>
    </div>

    <p style="font-size: 14px; color: #999;">
      This link will expire in 30 days. If you have trouble with the link, copy and paste this URL into your browser:<br>
      <a href="{{signingUrl}}" style="color: #6B7B5E; word-break: break-all;">{{signingUrl}}</a>
    </p>

    <p>If you have any questions, please reach out at
      <a href="mailto:katie@mapleandsprucefolkarts.com" style="color: #6B7B5E;">katie@mapleandsprucefolkarts.com</a>,
      call us at <a href="tel:+13043144506" style="color: #6B7B5E;">304-314-4506</a>,
      or visit our <a href="https://mapleandsprucefolkarts.com/contact" style="color: #6B7B5E;">contact page</a>.</p>
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Maple &amp; Spruce Folk Arts</strong><br>
    Morgantown, WV<br>
    <a href="mailto:katie@mapleandsprucefolkarts.com">katie@mapleandsprucefolkarts.com</a> | <a href="tel:+13043144506">304-314-4506</a><br>
    <a href="https://mapleandsprucefolkarts.com">mapleandsprucefolkarts.com</a>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: craft-club-manage-link
//
// Magic link emailed when a Craft Club member asks to manage their membership.
// The link carries a single-use token (~30 min) that lands them on the manage
// page, where they can cancel or change their payment method. Transactional.
// ---------------------------------------------------------------------------

const craftClubManageLinkSubject = 'Manage your Craft Club membership';

const craftClubManageLinkHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Manage your Craft Club membership</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Maple &amp; Spruce Folk Arts</h1>
  </div>
  <div class="content">
    <h2>Manage your Craft Club membership</h2>
    <p>You asked to manage your Craft Club membership. Use the secure link
      below to view your subscription, change your payment method, or cancel.</p>

    <div class="highlight-box">
      <strong style="color: #4A3728;">Your secure link</strong><br>
      <p style="text-align: center; margin: 16px 0;">
        <a href="{{manageUrl}}" style="display: inline-block; background-color: #6B7B5E; color: #ffffff; padding: 12px 32px; text-decoration: none; border-radius: 4px; font-weight: bold;">Manage my membership</a>
      </p>
    </div>

    <p style="font-size: 14px; color: #999;">
      This link expires in 30 minutes and can be used once. If you didn't
      request it, you can safely ignore this email. If the button doesn't work,
      copy and paste this URL into your browser:<br>
      <a href="{{manageUrl}}" style="color: #6B7B5E; word-break: break-all;">{{manageUrl}}</a>
    </p>

    <p>Questions? Reach out at
      <a href="mailto:katie@mapleandsprucefolkarts.com" style="color: #6B7B5E;">katie@mapleandsprucefolkarts.com</a>
      or call <a href="tel:+13043144506" style="color: #6B7B5E;">304-314-4506</a>.</p>
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Maple &amp; Spruce Folk Arts</strong><br>
    Morgantown, WV<br>
    <a href="mailto:katie@mapleandsprucefolkarts.com">katie@mapleandsprucefolkarts.com</a> | <a href="tel:+13043144506">304-314-4506</a><br>
    <a href="https://mapleandsprucefolkarts.com">mapleandsprucefolkarts.com</a>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: craft-club-welcome
//
// Sent when a member starts their Craft Club subscription. Transactional.
// ---------------------------------------------------------------------------

const craftClubWelcomeSubject = 'Welcome to the Craft Club!';

const craftClubWelcomeHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Welcome to the Craft Club</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Maple &amp; Spruce Folk Arts</h1>
  </div>
  <div class="content">
    <h2>Welcome to the Craft Club!</h2>
    <p>{{#if name}}Hi {{name}},{{else}}Hello,{{/if}}</p>
    <p>Your Craft Club membership is active. You can come in and use the studio
      during Craft Club hours for approved projects (stained glass and more).
      Materials are billed separately at the register.</p>
    <div class="highlight-box">
      <strong style="color: #4A3728;">Manage your membership anytime</strong><br>
      <p>Need to update your card or cancel? Visit
        <a href="https://mapleandsprucefolkarts.com/craft-club-manage" style="color: #6B7B5E;">the membership page</a>
        and we'll email you a secure link.</p>
    </div>
    <p>Questions? Reach out at
      <a href="mailto:katie@mapleandsprucefolkarts.com" style="color: #6B7B5E;">katie@mapleandsprucefolkarts.com</a>
      or call <a href="tel:+13043144506" style="color: #6B7B5E;">304-314-4506</a>.</p>
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Maple &amp; Spruce Folk Arts</strong><br>
    Morgantown, WV<br>
    <a href="mailto:katie@mapleandsprucefolkarts.com">katie@mapleandsprucefolkarts.com</a> | <a href="tel:+13043144506">304-314-4506</a><br>
    <a href="https://mapleandsprucefolkarts.com">mapleandsprucefolkarts.com</a>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: craft-club-cancelled
//
// Sent when a Craft Club membership is cancelled (self-service or by an admin).
// Transactional. {{periodEnd}} is the access-through date.
// ---------------------------------------------------------------------------

const craftClubCancelledSubject = 'Your Craft Club membership has been cancelled';

const craftClubCancelledHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Craft Club membership cancelled</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Maple &amp; Spruce Folk Arts</h1>
  </div>
  <div class="content">
    <h2>Your membership is cancelled</h2>
    <p>{{#if name}}Hi {{name}},{{else}}Hello,{{/if}}</p>
    <p>Your Craft Club membership has been cancelled and you won't be billed
      again.{{#if periodEnd}} You're welcome to keep using your studio access
      through <strong>{{periodEnd}}</strong>.{{/if}}</p>
    <p>We'd love to have you back anytime — just sign up again from the
      membership page.</p>
    <p>Questions? Reach out at
      <a href="mailto:katie@mapleandsprucefolkarts.com" style="color: #6B7B5E;">katie@mapleandsprucefolkarts.com</a>
      or call <a href="tel:+13043144506" style="color: #6B7B5E;">304-314-4506</a>.</p>
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Maple &amp; Spruce Folk Arts</strong><br>
    Morgantown, WV<br>
    <a href="mailto:katie@mapleandsprucefolkarts.com">katie@mapleandsprucefolkarts.com</a> | <a href="tel:+13043144506">304-314-4506</a><br>
    <a href="https://mapleandsprucefolkarts.com">mapleandsprucefolkarts.com</a>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: music-together-confirmation
//
// Sent when a family registers for a Music Together section. Transactional.
// Routes payment to MT's Square account. Data: parentName, sectionName,
// amountChargedLabel, isInstallments, secondInstallmentLabel,
// secondInstallmentDate, cardLast4, receiptUrl, calendarSubscribeUrl.
// ---------------------------------------------------------------------------

const musicTogetherConfirmationSubject =
  "You're registered! Music Together Maple & Spruce";

const musicTogetherConfirmationHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Music Together Registration Confirmed</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Music Together Maple &amp; Spruce</h1>
  </div>
  <div class="content">
    <h2>You're registered!</h2>
    <p>{{#if caregiverName}}Hi {{caregiverName}},{{else}}Hello,{{/if}}</p>
    <p>Welcome to Music Together&reg; Maple &amp; Spruce! We're so glad
      {{#if childNames}}{{childNames}} will{{else}}you'll{{/if}} be joining us.
      Your spot is confirmed:</p>

    <table class="detail-table">
      <tr>
        <td class="label">Class</td>
        <td>{{sectionName}}</td>
      </tr>
      {{#if firstClassDate}}
      <tr>
        <td class="label">Starts</td>
        <td>{{firstClassDate}} at {{firstClassTime}}</td>
      </tr>
      {{/if}}
      <tr>
        <td class="label">Where</td>
        <td>{{classLocation}}</td>
      </tr>
      <tr>
        <td class="label">Paid today</td>
        <td><strong>{{amountChargedLabel}}</strong></td>
      </tr>
    </table>

    {{#if isInstallments}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">Your second installment</strong><br>
      <p>We'll automatically charge <strong>{{secondInstallmentLabel}}</strong>
        on <strong>{{secondInstallmentDate}}</strong>{{#if cardLast4}} to the card
        ending in {{cardLast4}}{{/if}}. No action is needed, so you're all set.</p>
    </div>
    {{/if}}

    {{#if receiptUrl}}
    <p><a href="{{receiptUrl}}" style="color: #6B7B5E; font-weight: bold;">View Payment Receipt</a></p>
    {{/if}}

    <div class="highlight-box">
      <strong style="color: #4A3728;">What's next</strong><br>
      <p>We'll send a friendly reminder as your first class gets closer. Your
        Music Together songbook and materials will be mailed to the address you
        provided.</p>
    </div>

    {{#if calendarSubscribeUrl}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">Add your classes to your calendar</strong><br>
      <p>Subscribe once and your calendar stays up to date with your family's
        class schedule, with no need to add each session by hand, and any changes
        sync automatically.</p>
      <p><a href="{{calendarSubscribeUrl}}" style="color: #6B7B5E; font-weight: bold;">Subscribe to your class calendar</a></p>
      <p style="font-size: 12px; color: #999;">Works with Apple Calendar, Google
        Calendar, and Outlook. Keep this link private; it's unique to your family.</p>
    </div>
    {{/if}}

    <p>Questions? Reach out at
      <a href="mailto:musictogether@mapleandsprucefolkarts.com" style="color: #6B7B5E;">musictogether@mapleandsprucefolkarts.com</a>
      or call <a href="tel:+13046024030" style="color: #6B7B5E;">(304) 602-4030</a>.</p>
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Music Together Maple &amp; Spruce</strong><br>
    Morgantown, WV<br>
    <a href="mailto:musictogether@mapleandsprucefolkarts.com">musictogether@mapleandsprucefolkarts.com</a> | <a href="tel:+13046024030">(304) 602-4030</a><br>
    <span style="font-size: 12px; color: #999;">Music Together Maple &amp; Spruce is licensed by Music Together Worldwide. Music Together is a registered trademark.</span>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: music-together-installment-failed
//
// Sent when a scheduled installment charge (card on file) fails. Transactional,
// loud, no dunning. Data: installmentNumber, amountLabel, reason.
// ---------------------------------------------------------------------------

const musicTogetherInstallmentFailedSubject =
  'Action needed: your Music Together payment didn’t go through';

const musicTogetherInstallmentFailedHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Music Together payment failed</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Music Together Maple &amp; Spruce</h1>
  </div>
  <div class="content">
    <h2>We couldn't process your payment</h2>
    <p>Hello,</p>
    <p>We tried to charge installment {{installmentNumber}} of
      <strong>{{amountLabel}}</strong> to the card on file, but it didn't go
      through.</p>
    {{#if reason}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">Reason</strong><br>
      {{reason}}
    </div>
    {{/if}}
    <p>Please get in touch so we can update your payment details and keep your
      spot. Your enrollment isn't affected yet; we just need to sort out this
      charge.</p>
    <p>Reach out at
      <a href="mailto:musictogether@mapleandsprucefolkarts.com" style="color: #6B7B5E;">musictogether@mapleandsprucefolkarts.com</a>
      or call <a href="tel:+13046024030" style="color: #6B7B5E;">(304) 602-4030</a>.</p>
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Music Together Maple &amp; Spruce</strong><br>
    Morgantown, WV<br>
    <a href="mailto:musictogether@mapleandsprucefolkarts.com">musictogether@mapleandsprucefolkarts.com</a> | <a href="tel:+13046024030">(304) 602-4030</a><br>
    <span style="font-size: 12px; color: #999;">Music Together Maple &amp; Spruce is licensed by Music Together Worldwide. Music Together is a registered trademark.</span>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: music-together-reminder
//
// Day-of reminder email sent by `sendMusicTogetherReminders` (scheduled, 8am
// ET) to every confirmed family whose section meets that day. Transactional
// (relationship message), so no unsubscribe link. Carries the family's
// auto-updating calendar subscribe link. Data: parentName, sectionName,
// classDate, classStartTime, classLocation, calendarSubscribeUrl.
// ---------------------------------------------------------------------------

const musicTogetherReminderSubject =
  'Reminder: {{sectionName}} is today';

const musicTogetherReminderHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Music Together reminder</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Music Together Maple &amp; Spruce</h1>
  </div>
  <div class="content">
    <h2>See you today!</h2>
    <p>{{#if caregiverName}}Hi {{caregiverName}},{{else}}Hello,{{/if}}</p>
    <p>Just a friendly reminder that your <strong>{{sectionName}}</strong> Music
      Together&reg; class is today. We can't wait to see
      {{#if childNames}}{{childNames}}{{else}}you{{/if}}!</p>

    <table class="detail-table">
      <tr>
        <td class="label">When</td>
        <td>{{classStartTime}}, {{classDate}}</td>
      </tr>
      <tr>
        <td class="label">Where</td>
        <td>{{classLocation}}</td>
      </tr>
    </table>

    {{#if calendarSubscribeUrl}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">Keep your calendar in sync</strong><br>
      <p>Subscribe once and your family's Music Together schedule stays up to
        date automatically.</p>
      <p><a href="{{calendarSubscribeUrl}}" style="color: #6B7B5E; font-weight: bold;">Subscribe to your class calendar</a></p>
      <p style="font-size: 12px; color: #999;">Keep this link private; it's unique to your family.</p>
    </div>
    {{/if}}

    <p>Questions? Reply to this email, reach out at
      <a href="mailto:musictogether@mapleandsprucefolkarts.com" style="color: #6B7B5E;">musictogether@mapleandsprucefolkarts.com</a>,
      or call <a href="tel:+13046024030" style="color: #6B7B5E;">(304) 602-4030</a>.</p>
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Music Together Maple &amp; Spruce</strong><br>
    Morgantown, WV<br>
    <a href="mailto:musictogether@mapleandsprucefolkarts.com">musictogether@mapleandsprucefolkarts.com</a> | <a href="tel:+13046024030">(304) 602-4030</a><br>
    <span style="font-size: 12px; color: #999;">Music Together Maple &amp; Spruce is licensed by Music Together Worldwide. Music Together is a registered trademark.</span>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: music-together-manage-link
//
// Magic link emailed when an installment family asks to update the card on file
// for their Week-5 second charge. Carries a single-use token (~30 min) that
// lands them on the manage-payment page. Transactional.
// ---------------------------------------------------------------------------

const musicTogetherManageLinkSubject =
  'Update your Music Together payment method';

const musicTogetherManageLinkHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Update your Music Together payment method</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Maple &amp; Spruce Folk Arts</h1>
  </div>
  <div class="content">
    <h2>Update your payment method</h2>
    <p>You asked to update the card on file for your Music Together
      installment plan. Use the secure link below to enter a new card. It will
      be charged for your remaining installment.</p>

    <div class="highlight-box">
      <strong style="color: #4A3728;">Your secure link</strong><br>
      <p style="text-align: center; margin: 16px 0;">
        <a href="{{manageUrl}}" style="display: inline-block; background-color: #6B7B5E; color: #ffffff; padding: 12px 32px; text-decoration: none; border-radius: 4px; font-weight: bold;">Update my card</a>
      </p>
    </div>

    <p style="font-size: 14px; color: #999;">
      This link expires in 30 minutes and can be used once. If you didn't
      request it, you can safely ignore this email. If the button doesn't work,
      copy and paste this URL into your browser:<br>
      <a href="{{manageUrl}}" style="color: #6B7B5E; word-break: break-all;">{{manageUrl}}</a>
    </p>

    <p>Questions? Reach out at
      <a href="mailto:musictogether@mapleandsprucefolkarts.com" style="color: #6B7B5E;">musictogether@mapleandsprucefolkarts.com</a>
      or call <a href="tel:+13046024030" style="color: #6B7B5E;">(304) 602-4030</a>.</p>
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Maple &amp; Spruce Folk Arts</strong><br>
    Morgantown, WV<br>
    <a href="mailto:musictogether@mapleandsprucefolkarts.com">musictogether@mapleandsprucefolkarts.com</a> | <a href="tel:+13046024030">(304) 602-4030</a><br>
    <a href="https://mapleandsprucefolkarts.com">mapleandsprucefolkarts.com</a>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Seed to Firestore
// ---------------------------------------------------------------------------
// Music Together registration sequences (legacy #778)
//
// Copy from Stephanie's "Registration Email Sequences" doc: three emails for a
// regular session registration and three for a free demo RSVP, at signup, one
// week out, and two days out. Two deliberate departures from that doc:
//
//   1. DEMO LOCATION IS A MERGE FIELD, not the Beulah Road address. Demos are
//      regularly held offsite (a public library, a partner space), and the demo
//      record carries a required free-text `location` for exactly that reason.
//      Hardcoding the studio address would send families to the wrong building.
//   2. DEMO EMAILS DON'T NAME THE CHILD. The demo RSVP widget collects a family
//      name and email only — there is no child-name field to merge from — so
//      the demo copy says "your little one". Section emails, which register
//      children individually, do use {{childNames}}.
//
// Two templates have no counterpart in the doc because they cover states it
// doesn't reach: a demo RSVP that lands past capacity, and a section waitlist
// signup.
//
// `isCatchUp` is set only by tools/backfill-mt-signup-emails.ts, for families
// who signed up before any of this existed. It swaps the opening line so a
// weeks-old signup doesn't get something that reads as an instant auto-reply.
// ---------------------------------------------------------------------------

/** Music Together contact block — Stephanie's line, not the shop's. */
const MT_PHONE_DISPLAY = '(304) 602-4030';
const MT_PHONE_HREF = '+13046024030';
const MT_EMAIL = 'musictogether@mapleandsprucefolkarts.com';

/**
 * Shared chrome for every Music Together email: brand header, Stephanie's
 * sign-off, contact block, and the Music Together Worldwide licensee credit.
 *
 * `title` is the <title> tag; `body` is the message HTML.
 */
const mtLayout = (title: string, body: string) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Music Together Maple &amp; Spruce</h1>
  </div>
  <div class="content">
${body}
    <p style="margin-top: 28px;">Warmly,<br>
      <strong style="color: #4A3728;">Stephanie</strong><br>
      Music Together Maple &amp; Spruce</p>
  </div>
  <div class="footer">
    <strong style="color: #4A3728;">Music Together Maple &amp; Spruce</strong><br>
    Morgantown, WV<br>
    <a href="mailto:${MT_EMAIL}">${MT_EMAIL}</a> | <a href="tel:${MT_PHONE_HREF}">${MT_PHONE_DISPLAY}</a><br>
    <span style="font-size: 12px; color: #999;">Music Together Maple &amp; Spruce is licensed by Music Together Worldwide. Music Together is a registered trademark.</span>
  </div>
</div>
</body>
</html>`;

/** "Reply here or call or text" — repeated at the end of every message. */
const mtContactLine = `<p>Questions? Just reply to this email, or call or text
      <a href="tel:${MT_PHONE_HREF}" style="color: #6B7B5E;">${MT_PHONE_DISPLAY}</a>.</p>`;

/** The "what to expect on your first visit" bullets. */
const mtWhatToKnow = (firstVisit: boolean) => `<div class="highlight-box">
      <strong style="color: #4A3728;">A few things to know</strong>
      <ul style="margin: 12px 0 0; padding-left: 20px;">
        <li style="margin-bottom: 8px;">Please arrive about 10 minutes early so you can settle in${
          firstVisit ? ' and we can start right on time' : ''
        }.</li>
        <li style="margin-bottom: 8px;">Wear comfortable clothes you can move, sit, and play on the floor in, for both you and your little one.</li>
        <li>Come as you are. There's no right way to participate; children learn by watching, listening, and joining in when they're ready.</li>
      </ul>
    </div>`;

// --- Demo: RSVP confirmation ------------------------------------------------

const mtDemoRsvpConfirmedSubject =
  "You're registered for a free demo! Music Together Maple & Spruce";

const mtDemoRsvpConfirmedHtml = mtLayout(
  'Your Music Together demo is confirmed',
  `    <h2>Your spot is confirmed!</h2>
    <p>{{#if caregiverName}}Hi {{caregiverName}},{{else}}Hello,{{/if}}</p>
    {{#if isCatchUp}}
    <p>Thanks for registering for a free Music Together&reg; demo class, and
      apologies for the slow confirmation. We're just getting our confirmation
      emails switched on, and we didn't want another day to pass without saying
      hello. <strong>Your spot is confirmed</strong>, and we're excited to give
      you a taste of what a class is really like:</p>
    {{else}}
    <p>Thanks for registering for a free Music Together&reg; demo class! We're
      excited to welcome you and give you a taste of what a class is really
      like. Your spot is confirmed:</p>
    {{/if}}

    <table class="detail-table">
      <tr>
        <td class="label">Demo class</td>
        <td>{{demoTitle}}</td>
      </tr>
      <tr>
        <td class="label">When</td>
        <td>{{demoDate}} at {{demoTime}}</td>
      </tr>
      <tr>
        <td class="label">Where</td>
        <td>{{demoLocation}}</td>
      </tr>
    </table>

    <p>We'll send a friendly reminder before your visit. We can't wait to make
      music with you!</p>
    ${mtContactLine}`
);

// --- Demo: waitlisted -------------------------------------------------------
//
// No counterpart in Stephanie's doc — this is the past-capacity branch of the
// same RSVP form. It must NOT read like a confirmation: the family does not
// have a seat, and telling them when and where to show up would be worse than
// saying nothing.

const mtDemoRsvpWaitlistedSubject =
  "You're on the waitlist for the {{demoDate}} demo";

const mtDemoRsvpWaitlistedHtml = mtLayout(
  'Music Together demo waitlist',
  `    <h2>You're on the list</h2>
    <p>{{#if caregiverName}}Hi {{caregiverName}},{{else}}Hello,{{/if}}</p>
    {{#if isCatchUp}}
    <p>Thanks for your interest in our free Music Together&reg; demo class, and
      apologies for the slow reply. This one filled up before we could get back
      to you, so you're on the waitlist for:</p>
    {{else}}
    <p>Thanks for your interest in our free Music Together&reg; demo class! This
      one has filled up, so we've added you to the waitlist for:</p>
    {{/if}}

    <table class="detail-table">
      <tr>
        <td class="label">Demo class</td>
        <td>{{demoDate}} at {{demoTime}}</td>
      </tr>
      <tr>
        <td class="label">Where</td>
        <td>{{demoLocation}}</td>
      </tr>
    </table>

    <p><strong style="color: #4A3728;">You don't have a spot yet</strong>, but
      families' plans change often, and we'll email you right away if one opens
      up. We also add demo dates regularly, so if another works better for you,
      let us know and we'll hold you a place.</p>
    ${mtContactLine}`
);

// --- Section waitlist -------------------------------------------------------
//
// Also absent from the doc. Note `name` and `availability` are both optional —
// the section page runs an email-only "coming soon" capture too — so both are
// wrapped in {{#if}}.

const mtWaitlistConfirmationSubject =
  "You're on the Music Together waitlist";

const mtWaitlistConfirmationHtml = mtLayout(
  'Music Together waitlist',
  `    <h2>You're on the list</h2>
    <p>{{#if name}}Hi {{name}},{{else}}Hello,{{/if}}</p>
    {{#if isCatchUp}}
    <p>Thanks for your interest in Music Together&reg; Maple &amp; Spruce, and
      apologies for the slow reply. We're just getting our confirmation emails
      switched on, and we didn't want another day to pass without letting you
      know you're on the waitlist{{#if sectionName}} for <strong>{{sectionName}}</strong>{{/if}}.</p>
    {{else}}
    <p>Thanks for your interest in Music Together&reg; Maple &amp; Spruce! You're
      on the waitlist{{#if sectionName}} for <strong>{{sectionName}}</strong>{{/if}},
      and we've noted where you are in line.</p>
    {{/if}}

    {{#if availability}}
    <table class="detail-table">
      <tr>
        <td class="label">Your availability</td>
        <td>{{availability}}</td>
      </tr>
    </table>
    {{/if}}

    <div class="highlight-box">
      <strong style="color: #4A3728;">What happens next</strong>
      <p style="margin-bottom: 0;">Classes are small on purpose, eight families at
        most, so spots open up regularly as schedules shift. We work through
        the waitlist in order, and we'll email you as soon as one is yours. If
        we can open another class time, we'll reach out about that too.</p>
    </div>

    <p>In the meantime, our free demo classes are a lovely way to try Music
      Together while you wait. We'd love to see you at one.</p>
    ${mtContactLine}`
);

// --- Demo: one week out -----------------------------------------------------

const mtDemoReminder7dSubject = 'Your free demo is one week away! 🎶';

const mtDemoReminder7dHtml = mtLayout(
  'Your Music Together demo is one week away',
  `    <h2>One week to go!</h2>
    <p>{{#if caregiverName}}Hi {{caregiverName}},{{else}}Hello,{{/if}}</p>
    <p>Your free Music Together&reg; demo class is almost here, and we're
      looking forward to welcoming you this {{demoDay}}!</p>

    <table class="detail-table">
      <tr>
        <td class="label">Demo class</td>
        <td>{{demoTitle}}</td>
      </tr>
      <tr>
        <td class="label">When</td>
        <td>{{demoDate}} at {{demoTime}}</td>
      </tr>
      <tr>
        <td class="label">Where</td>
        <td>{{demoLocation}}</td>
      </tr>
    </table>

    ${mtWhatToKnow(false)}

    <p>See you soon!</p>
    ${mtContactLine}`
);

// --- Demo: two days out (carries the founding-family enrollment nudge) -------

const mtDemoReminder48hSubject = 'See you in two days, plus a welcome gift 🎁';

const mtDemoReminder48hHtml = mtLayout(
  'Your Music Together demo is in two days',
  `    <h2>See you in two days!</h2>
    <p>{{#if caregiverName}}Hi {{caregiverName}},{{else}}Hello,{{/if}}</p>
    <p>Your free Music Together&reg; demo class is just two days away, and we
      can't wait to see you!</p>

    <table class="detail-table">
      <tr>
        <td class="label">When</td>
        <td>{{demoDate}} at {{demoTime}}</td>
      </tr>
      <tr>
        <td class="label">Where</td>
        <td>{{demoLocation}}</td>
      </tr>
    </table>

    <p>Plan to arrive about 10 minutes early and dress comfortably for moving
      and playing on the floor. Just bring yourselves!</p>

    <div class="highlight-box">
      <strong style="color: #4A3728;">A welcome gift for founding families</strong>
      <p style="margin-bottom: 0;">If you love it as much as we think you will,
        we'd be delighted to have you join us for the full session. As one of our
        founding families you'll receive a take-home instrument kit to keep the
        music going at home. We can share all the details when you visit, or you
        can reach out anytime.</p>
    </div>

    <p>See you {{demoDay}}!</p>
    ${mtContactLine}`
);

// --- Section: first class one week out --------------------------------------

const mtFirstClass7dSubject = 'One week until your first class! 🎶';

const mtFirstClass7dHtml = mtLayout(
  'One week until your first Music Together class',
  `    <h2>One week to go!</h2>
    <p>{{#if caregiverName}}Hi {{caregiverName}},{{else}}Hello,{{/if}}</p>
    <p>Your first Music Together&reg; class is almost here, and we're looking
      forward to welcoming {{#if childNames}}{{childNames}}{{else}}your family{{/if}}
      this {{classDay}}!</p>

    <table class="detail-table">
      <tr>
        <td class="label">Class</td>
        <td>{{sectionName}}</td>
      </tr>
      <tr>
        <td class="label">First class</td>
        <td>{{classDate}} at {{classStartTime}}</td>
      </tr>
      <tr>
        <td class="label">Where</td>
        <td>{{classLocation}}</td>
      </tr>
    </table>

    ${mtWhatToKnow(true)}

    {{#if calendarSubscribeUrl}}
    <p><a href="{{calendarSubscribeUrl}}" style="color: #6B7B5E; font-weight: bold;">Subscribe to your class calendar</a>
      and your family's whole schedule stays up to date automatically.
      <span style="font-size: 12px; color: #999;">Keep this link private; it's unique to your family.</span></p>
    {{/if}}

    <p>See you soon!</p>
    ${mtContactLine}`
);

// --- Section: first class two days out --------------------------------------

const mtFirstClass48hSubject = 'See you in two days! 🎵';

const mtFirstClass48hHtml = mtLayout(
  'Your first Music Together class is in two days',
  `    <h2>See you in two days!</h2>
    <p>{{#if caregiverName}}Hi {{caregiverName}},{{else}}Hello,{{/if}}</p>
    <p>Just a quick reminder that your first Music Together&reg; class is coming
      up in two days. We can't wait to see
      {{#if childNames}}{{childNames}}{{else}}you{{/if}}!</p>

    <table class="detail-table">
      <tr>
        <td class="label">When</td>
        <td>{{classDate}} at {{classStartTime}}</td>
      </tr>
      <tr>
        <td class="label">Where</td>
        <td>{{classLocation}}</td>
      </tr>
    </table>

    <p>Plan to arrive about 10 minutes early, and dress comfortably for moving
      and playing on the floor. That's all you need, so just bring yourselves!</p>

    <p>See you {{classDay}}!</p>
    ${mtContactLine}`
);

// ---------------------------------------------------------------------------
// Template: gift-card (#300)
//
// The email that carries a gift card's code. Sent by `giftCards/purchaseGiftCard`
// to whoever the buyer chose: the recipient, or the buyer to print. The code
// arrives already grouped in fours. Customer copy: no em dashes.
//
// A buyer printing it gets `printUrl` (#371): a secret link to the card drawn
// on the certificate printed in the shop, to print or save as a PDF. The card
// in the email stays as the fallback, and is all there is without `printUrl`.
// ---------------------------------------------------------------------------

const giftCardSubject =
  '{{#if isClass}}{{#if forBuyer}}Your class voucher is ready to print{{else}}{{buyerName}} is giving you a class at Maple & Spruce{{/if}}{{else}}{{#if forBuyer}}Your Maple & Spruce gift card{{else}}{{buyerName}} sent you a Maple & Spruce gift card{{/if}}{{/if}}';

/** The printed certificate's artwork, also on the website's gift card page. */
const GIFT_CARD_ART_URL =
  'https://cdn.prod.website-files.com/691a5d6c07ba1bf4714e826f/6b0f55c36978b9991bc0ecce_gift-card-leaves.png';

/** The gift card page's look, on top of the shared styles. */
const giftCardStyles = `
  .gc-content { padding: 32px 24px; color: #55524A; font-size: 16px; line-height: 1.6; }
  .gc-content h2 { color: #4A3728; font-size: 26px; line-height: 1.25; margin: 0 0 16px; }
  .gc-content h3 { color: #4A3728; font-size: 19px; margin: 32px 0 8px; }
  .gc-button { display: inline-block; background-color: #56664A; color: #ffffff; font-family: Archivo, Arial, sans-serif; font-size: 16px; font-weight: bold; text-decoration: none; padding: 15px 28px; border-radius: 999px; }
  .gc-foot { background-color: #F6F4EE; padding: 24px; text-align: center; color: #55524A; font-size: 14px; line-height: 1.5; }
  @media print {
    body { background-color: #ffffff !important; }
    .gc-no-print { display: none !important; }
    .gc-content { padding: 0 !important; }
    table { page-break-inside: avoid; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
`;

/** The shared top of the gift card emails. */
const giftCardHeader = `
  <div class="gc-no-print" style="background-color: #F6F4EE; padding: 24px; text-align: center; border-bottom: 1px solid #E4E1D6;">
    <span style="color: #56664A; font-size: 22px; font-weight: bold;">Maple &amp; Spruce Folk Arts</span>
  </div>`;

/** The shared foot of the gift card emails. */
const giftCardFooter = `
  <div class="gc-foot gc-no-print">
    <strong style="color: #4A3728;">Maple &amp; Spruce Folk Arts</strong><br>
    688 Beulah Rd, Morgantown, WV<br>
    <a href="mailto:katie@mapleandsprucefolkarts.com" style="color: #56664A;">katie@mapleandsprucefolkarts.com</a> | <a href="tel:+13043144506" style="color: #56664A;">304-314-4506</a><br>
    <a href="https://mapleandsprucefolkarts.com" style="color: #56664A;">mapleandsprucefolkarts.com</a>
  </div>`;

/** The card itself: artwork, value, message and code. Prints on its own. */
const giftCardCertificate = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #E5E7DF; border-radius: 14px; margin: 24px 0;">
      <tr>
        <td align="center" style="padding: 28px 20px; color: #413023;">
          <img src="${GIFT_CARD_ART_URL}" alt="Hands placing stained glass leaves" width="170" style="display: block; width: 170px; max-width: 60%; height: auto; border: 0; margin: 0 auto 16px;">
          <p style="margin: 0; font-size: {{#if isClass}}28px{{else}}34px{{/if}}; line-height: 1.2; font-weight: bold;">{{#if headline}}{{headline}}{{else}}{{description}}{{/if}}</p>
          <p style="margin: 0 0 8px; font-size: 24px; line-height: 1.3; font-weight: bold;">{{#if isClass}}Class Voucher{{else}}Gift Card{{/if}}</p>
          {{#if recipientName}}<p style="margin: 0; font-size: 16px;">For {{recipientName}}</p>{{/if}}
          {{#if giftFor}}<p style="margin: 0; font-size: 16px;">For {{giftFor}}</p>{{/if}}
          <p style="margin: 0; font-size: 16px;">From {{buyerName}}</p>
          {{#if message}}<p style="margin: 16px 0 0; font-size: 17px; line-height: 1.5; font-style: italic; white-space: pre-line;">{{message}}</p>{{/if}}
          <p style="margin: 20px 0 8px; font-size: 14px; color: #546346;">{{#if isClass}}Class voucher code{{else}}Gift card code{{/if}}</p>
          <p style="margin: 0;"><span style="display: inline-block; background-color: #ffffff; border: 2px dashed #56664A; color: #4A3728; font-family: 'Courier New', monospace; font-size: 22px; font-weight: bold; letter-spacing: 2px; padding: 12px 18px; border-radius: 6px;">{{code}}</span></p>
          <p style="margin: 16px 0 0; font-size: 14px; color: #546346;">{{#if isClass}}Good for one class, materials included. It never expires.{{else}}Good for classes and handmade goods at Maple &amp; Spruce. It never expires.{{/if}}</p>
        </td>
      </tr>
    </table>`;

const giftCardHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{{#if isClass}}Your class voucher{{else}}Your Maple &amp; Spruce gift card{{/if}}</title>
<style>${styles}${giftCardStyles}</style>
</head>
<body>
<div class="wrapper">${giftCardHeader}
  <div class="gc-content">
    <div class="gc-no-print">
    {{#if forBuyer}}
    <h2>Your {{#if isClass}}class voucher{{else}}gift card{{/if}} is ready</h2>
    <p>Hi {{buyerName}},</p>
    {{#if printUrl}}
    <p>Thank you! Your {{#if isClass}}class voucher{{else}}gift card{{/if}}{{#if giftFor}} for {{giftFor}}{{/if}} is ready, with your names{{#if message}} and message{{/if}} on it. Open it, then print it or save it as a PDF.</p>
    <p class="gc-no-print" style="text-align: center; margin: 24px 0;"><a class="gc-button" href="{{printUrl}}" style="color: #ffffff;">Print your {{#if isClass}}class voucher{{else}}gift card{{/if}}</a></p>
    <p>Anyone with this link can see the code, so keep this email to yourself. You can also print this email, or write the code below on a card.</p>
    {{else}}
    <p>Thank you! Here is the {{#if isClass}}class voucher{{else}}gift card{{/if}} you bought{{#if giftFor}} for {{giftFor}}{{/if}}. Print this email and tuck it in an envelope, or write the code on a card.</p>
    {{/if}}
    {{else}}
    <h2>{{#if isClass}}{{buyerName}} is giving you a class!{{else}}{{buyerName}} sent you a gift card!{{/if}}</h2>
    <p>{{#if recipientName}}Hi {{recipientName}},{{else}}Hello,{{/if}}</p>
    {{#if isClass}}<p>You are going to make something! Your class is {{headline}}. You pick the date, and materials are included.</p>{{else}}<p>You can use it for a class or for something handmade in our shop.</p>{{/if}}
    {{/if}}
    </div>
${giftCardCertificate}

    <h3>How to use it</h3>
    <ul>
      {{#if isClass}}
      <li>Choose a {{headline}} date at mapleandsprucefolkarts.com/upcoming-classes.</li>
      <li>At checkout, choose "Have a gift card or class voucher?" and enter the code. It covers one class in full.</li>
      <li>Would you like something else instead? Its value can go toward another class or anything in our shop.</li>
      {{else}}
      <li>For a class: choose one at mapleandsprucefolkarts.com/upcoming-classes and enter the code at checkout.</li>
      <li>In the shop: show this email or the code at the register.</li>
      {{/if}}
      <li>It can't be used for Music Together, which is a separate business.</li>
    </ul>

    <p class="gc-no-print" style="text-align: center; margin: 28px 0;"><a class="gc-button" href="https://mapleandsprucefolkarts.com/upcoming-classes" style="color: #ffffff;">See upcoming classes</a></p>

    {{#if forBuyer}}
    <p class="gc-no-print">Keep the code safe: it works like cash.</p>
    {{/if}}

    <p class="gc-no-print">Questions? Reach us at
      <a href="mailto:katie@mapleandsprucefolkarts.com" style="color: #56664A;">katie@mapleandsprucefolkarts.com</a>
      or <a href="tel:+13043144506" style="color: #56664A;">304-314-4506</a>.</p>
  </div>${giftCardFooter}
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: gift-card-purchase-confirmation (#300)
//
// Sent to the buyer when the gift went straight to the recipient. Shows only
// the last 4 digits: the full code went to the recipient.
// ---------------------------------------------------------------------------

const giftCardPurchaseConfirmationSubject =
  'Your {{#if isClass}}class voucher{{else}}gift card{{/if}} for {{#if recipientName}}{{recipientName}}{{else}}{{recipientEmail}}{{/if}} is on its way';

const giftCardPurchaseConfirmationHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Your gift is on its way</title>
<style>${styles}${giftCardStyles}</style>
</head>
<body>
<div class="wrapper">${giftCardHeader}
  <div class="gc-content">
    <h2>Your {{#if isClass}}class voucher{{else}}gift card{{/if}} is on its way</h2>
    <p>Hi {{buyerName}},</p>
    <p>Thank you! We emailed your {{#if isClass}}class voucher{{else}}gift card{{/if}} to {{#if recipientName}}{{recipientName}} at {{/if}}{{recipientEmail}}.</p>

    <table class="detail-table">
      <tr>
        <td class="label">{{#if isClass}}Good for{{else}}Gift card for{{/if}}</td>
        <td>{{description}}</td>
      </tr>
      {{#if last4}}
      <tr>
        <td class="label">Card ending in</td>
        <td>{{last4}}</td>
      </tr>
      {{/if}}
    </table>

    {{#if message}}
    <div class="highlight-box">
      <strong style="color: #4A3728;">Your message</strong><br>
      <span style="white-space: pre-line;">{{message}}</span>
    </div>
    {{/if}}

    <p>If it does not arrive, ask them to check their spam folder, or reach us at
      <a href="mailto:katie@mapleandsprucefolkarts.com" style="color: #56664A;">katie@mapleandsprucefolkarts.com</a>
      or <a href="tel:+13043144506" style="color: #56664A;">304-314-4506</a> and we will resend it.</p>
  </div>${giftCardFooter}
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: gift-card-refund-needed (#300, staff only)
//
// A buyer paid, the card could not be made, and the automatic refund failed
// too. Goes to ADMIN_ALERT_EMAIL so a person refunds by hand.
// ---------------------------------------------------------------------------

const giftCardRefundNeededSubject = 'Action needed: refund a gift card purchase ({{amount}})';

const giftCardRefundNeededHtml = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Gift card refund needed</title><style>${styles}</style></head>
<body>
<div class="wrapper">
  <div class="content">
    <h2>A gift card purchase needs a refund</h2>
    <p>A customer paid {{amount}} for a gift card on the website, but Square could not create the card, and the automatic refund also failed. Please refund the payment in the Square Dashboard, or make the card by hand.</p>
    <table class="detail-table">
      <tr><td class="label">Buyer email</td><td>{{buyerEmail}}</td></tr>
      <tr><td class="label">Square payment</td><td>{{squarePaymentId}}</td></tr>
      <tr><td class="label">Square order</td><td>{{squareOrderId}}</td></tr>
    </table>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------
// Template: instructor-payout-paid
//
// Sent to a class instructor when their statement is marked paid. The data is
// built by `instructorPayoutEmail` (domain). It never names a student.
// ---------------------------------------------------------------------------

const instructorPayoutPaidSubject = 'Maple & Spruce paid you {{total}}';

const instructorPayoutPaidHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Your class pay</title>
<style>${styles}</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>Maple &amp; Spruce Folk Arts</h1>
  </div>
  <div class="content">
    <h2>We paid you {{total}}</h2>
    <p>Hi {{instructorName}},</p>
    <p>Thank you for teaching with us. Here is what this payment covers.</p>

    <table class="detail-table">
      {{#each classes}}
      <tr>
        <td><strong style="color: #4A3728;">{{className}}</strong><br>{{dates}} &middot; {{seats}} {{#if oneSeat}}seat{{else}}seats{{/if}}</td>
        <td style="text-align: right; white-space: nowrap;">{{share}}</td>
      </tr>
      {{/each}}
      {{#each adjustments}}
      <tr>
        <td>{{#if moved}}Student moved to another class{{else}}Refund{{/if}} after an earlier payment: {{className}}</td>
        <td style="text-align: right; white-space: nowrap;">{{amount}}</td>
      </tr>
      {{/each}}
      <tr>
        <td class="label">Total</td>
        <td style="text-align: right; white-space: nowrap;"><strong>{{total}}</strong></td>
      </tr>
    </table>

    <table class="detail-table">
      <tr>
        <td class="label">Paid on</td>
        <td>{{paidOn}}</td>
      </tr>
      <tr>
        <td class="label">Paid with</td>
        <td>{{paymentMethod}}</td>
      </tr>
    </table>

    <p>If anything looks wrong, just reply to this email.</p>
  </div>
  <div class="footer">
    <strong>Maple &amp; Spruce Folk Arts</strong><br>
    <a href="mailto:katie@mapleandsprucefolkarts.com">katie@mapleandsprucefolkarts.com</a> | <a href="tel:+13043144506">304-314-4506</a>
  </div>
</div>
</body>
</html>`;

// ---------------------------------------------------------------------------

interface EmailTemplate {
  subject: string;
  html: string;
}

const templates: Record<string, EmailTemplate> = {
  'registration-confirmation': {
    subject: registrationConfirmationSubject,
    html: registrationConfirmationHtml,
  },
  'registration-confirmation-attendee': {
    subject: registrationConfirmationAttendeeSubject,
    html: registrationConfirmationAttendeeHtml,
  },
  'registration-cancellation-requested': {
    subject: registrationCancellationRequestedSubject,
    html: registrationCancellationRequestedHtml,
  },
  'registration-cancellation-request-staff': {
    subject: registrationCancellationRequestStaffSubject,
    html: registrationCancellationRequestStaffHtml,
  },
  'registration-cancelled-online-staff': {
    subject: registrationCancelledOnlineStaffSubject,
    html: registrationCancelledOnlineStaffHtml,
  },
  'registration-cancelled': {
    subject: registrationCancelledSubject,
    html: registrationCancelledHtml,
  },
  'class-reminder': {
    subject: classReminderSubject,
    html: classReminderHtml,
  },
  'class-follow-up': {
    subject: classFollowUpSubject,
    html: classFollowUpHtml,
  },
  'class-spot-available': {
    subject: classSpotAvailableSubject,
    html: classSpotAvailableHtml,
  },
  'waitlist-follow-up': {
    subject: waitlistFollowUpSubject,
    html: waitlistFollowUpHtml,
  },
  'agreement-signing-request': {
    subject: agreementSigningRequestSubject,
    html: agreementSigningRequestHtml,
  },
  'craft-club-manage-link': {
    subject: craftClubManageLinkSubject,
    html: craftClubManageLinkHtml,
  },
  'craft-club-welcome': {
    subject: craftClubWelcomeSubject,
    html: craftClubWelcomeHtml,
  },
  'craft-club-cancelled': {
    subject: craftClubCancelledSubject,
    html: craftClubCancelledHtml,
  },
  'music-together-confirmation': {
    subject: musicTogetherConfirmationSubject,
    html: musicTogetherConfirmationHtml,
  },
  'music-together-installment-failed': {
    subject: musicTogetherInstallmentFailedSubject,
    html: musicTogetherInstallmentFailedHtml,
  },
  'music-together-reminder': {
    subject: musicTogetherReminderSubject,
    html: musicTogetherReminderHtml,
  },
  'music-together-manage-link': {
    subject: musicTogetherManageLinkSubject,
    html: musicTogetherManageLinkHtml,
  },
  'music-together-demo-rsvp-confirmed': {
    subject: mtDemoRsvpConfirmedSubject,
    html: mtDemoRsvpConfirmedHtml,
  },
  'music-together-demo-rsvp-waitlisted': {
    subject: mtDemoRsvpWaitlistedSubject,
    html: mtDemoRsvpWaitlistedHtml,
  },
  'music-together-waitlist-confirmation': {
    subject: mtWaitlistConfirmationSubject,
    html: mtWaitlistConfirmationHtml,
  },
  'music-together-demo-reminder-7d': {
    subject: mtDemoReminder7dSubject,
    html: mtDemoReminder7dHtml,
  },
  'music-together-demo-reminder-48h': {
    subject: mtDemoReminder48hSubject,
    html: mtDemoReminder48hHtml,
  },
  'music-together-first-class-7d': {
    subject: mtFirstClass7dSubject,
    html: mtFirstClass7dHtml,
  },
  'music-together-first-class-48h': {
    subject: mtFirstClass48hSubject,
    html: mtFirstClass48hHtml,
  },
  'gift-card': {
    subject: giftCardSubject,
    html: giftCardHtml,
  },
  'gift-card-purchase-confirmation': {
    subject: giftCardPurchaseConfirmationSubject,
    html: giftCardPurchaseConfirmationHtml,
  },
  'gift-card-refund-needed': {
    subject: giftCardRefundNeededSubject,
    html: giftCardRefundNeededHtml,
  },
  'instructor-payout-paid': {
    subject: instructorPayoutPaidSubject,
    html: instructorPayoutPaidHtml,
  },
};

async function seed(): Promise<void> {
  const collection = db.collection('email-templates');

  const unknown = only?.filter((id) => !(id in templates)) ?? [];
  if (unknown.length > 0) {
    throw new Error(`No such template: ${unknown.join(', ')}`);
  }

  for (const [id, template] of Object.entries(templates)) {
    if (only && !only.includes(id)) continue;
    await collection.doc(id).set(template);
    console.log(`  ✓ ${id}`);
  }

  console.log('\nDone. Templates seeded successfully.');
}

seed().catch((err) => {
  console.error('Failed to seed email templates:', err);
  process.exit(1);
});
