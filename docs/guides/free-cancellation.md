# Free cancellation (class registrations)

The published policy gives a full refund to anyone who tells us **at least two weeks before
their class**. Like Airbnb at checkout, we show that as a date, and only while it is ahead:

> **Free cancellation until Sat, Nov 21 at 10:00 AM**

After the date we say nothing about cancelling. People can still email or call Katie, as
they always could.

Music Together has its own policy ($25 fee) and does not use any of this.

## The rule

- Two weeks before the class's **first session**, or before the **booked hour** for a private
  group, at the same clock time in Eastern (a clock change in between does not move it).
- Code: `libs/ts/domain/src/lib/free-cancellation.ts` (`freeCancellationUntil`,
  `FREE_CANCELLATION_WEEKS`).

## Where it shows

| Place | Before the date | After the date |
|---|---|---|
| Class checkout (by **Payment**) | "Free cancellation until …" | nothing |
| Confirmation screen | the date, a **cancel online** link, Katie's email | nothing |
| Confirmation email | the date and a "cancel online" link | nothing |
| Cancel page (`/cancel`) | the booking and a **Cancel registration** button | the booking and Katie's contact only |

A booking made inside the two weeks never shows the line at all. A sent email cannot hide
itself later, but it names the date, so it promises nothing after it.

The email line comes from the shared confirmation mail
(`registration-confirmation.utility.ts`, option `offerFreeCancellation`). The in-page checkout
and the Square-hosted checkout turn it on. A sale rung up at the register does not: its refund
cannot be made online (it may be cash, or share a payment with shop items), so register
customers ask Katie as before. If one finds the cancel page anyway, it goes to her.

## The cancel page

`https://mapleandsprucefolkarts.com/cancel`, holding the **Cancel Registration** code component
(`apps/webflow-components/src/cancel-registration.webflow.tsx`). The confirmation screen and
email link to it with `?confirmation=MS-XXXXXX` filled in.

1. The customer enters their confirmation number and the email they booked with. Both must
   match. Anything else is the same "couldn't find it". The page then shows the class, date,
   amount paid and status (`publicSite/lookupRegistrationForCancellation`).
2. Before the date, **Cancel registration** asks once more, and why (a list in
   `libs/ts/domain/src/lib/cancellation-reason.ts`, with "Prefer not to say"), then calls
   `registrationPayments/cancelOwnRegistration`. That checks the date again on the server,
   refunds everything to where it was paid from (card, gift card, or each its share), marks the
   registration `refunded` (or `cancelled` if nothing was paid) and records it in its history as
   done by the customer. The seat, Square stock and waitlist emails follow from the same
   triggers as a staff cancellation.
3. The customer is emailed the refund amount (`registration-cancelled`). Katie is not emailed
   (her choice, 2026-12-28): there is nothing for her to do. The reason is saved as
   `cancellationReason` and shows in the registration's details.

### When Katie finishes it

Nothing is refunded online, and the page says Katie will finish it, when:

- it was paid at the register;
- it is a private group;
- some of it was refunded before;
- money was paid but there is no Square payment that adds up to it;
- another registration shares its payment (it was moved from another class);
- Square refused the refund. If a gift card and a card paid and only one went back, the page
  and Katie's email say how much did.

Then it works as it always did: `cancellationRequestedAt` is recorded once, Katie is emailed
with the reason (`registration-cancellation-request-staff`), the customer is told it is with her
(`registration-cancellation-requested`), and it stays on the Home **Inbox** as "Cancel request"
until she cancels it on the roster or marks it done. The rules are `onlineCancellationBlocker`
in `free-cancellation.ts`.

### Why it cannot refund twice

- One cancellation at a time: `RegistrationRepository.claimCancellation` holds the registration
  for up to two minutes (`registrations/{id}/locks/cancellation`). Staff cancelling takes the
  same hold, so a double click, a second tab and Katie cannot overlap.
- The refund's idempotency key is always the same for a registration. If Square refunded but the
  save failed, the page says it is still being worked on, and the next try gets the first refund
  back from Square and finishes. Square's `refund.updated` webhook finishes it too.
- Each Square refund id is counted once, whoever records it first.

All calls require App Check and are throttled (ADR-037). `cancelOwnRegistration` is a route on
`registrationPayments` because it needs Square, which the lookup's warm `publicSite` function
does not load.

`requestRegistrationCancellation` is what the page sent before online cancelling. It stays, as a
request only, until the website runs the new widget; then it can be deleted.

## Setup after a merge that changes this

1. **Seed the email templates** in both projects:
   ```bash
   npx tsx tools/seed-email-templates.ts
   npx tsx tools/seed-email-templates.ts --prod
   ```
2. **Then** accept the code component library update in Webflow and **publish the site**. Until
   then the page keeps its old button, which sends Katie a request.
