# Selling gift cards and class vouchers on the website (#300)

## The words we use

| Say | Means | Never say |
|---|---|---|
| **Gift card** | An amount of money for classes or the shop | |
| **Class voucher** ("give a class") | One class of a type; they pick the date | gift card, gift certificate, class certificate |

The code and database still say `classCertificate` and `giftCertificate…` for a class voucher.
Both are Square gift cards underneath, so a voucher's value also spends in the shop.

The Webflow **Gift Card** code component sells Maple & Spruce gift cards from our own page.
Square still owns every card: its balance, its code and its history. The admin Gift Cards
page reads them back, and a card bought online shows a "Bought online" box there with the
buyer, who it was for and the message.

## What Katie controls (#309)

- **Amounts: Admin > Settings > Gift cards.** The one-tap amounts (1 to 4 of them, today
  $25, $50, $100) and the lowest and highest "Other amount" (today $10 and $500). Whole
  dollars only; the lowest can be no less than $5 and the highest no more than $1,000, and
  every one-tap amount must sit between them. Nothing stored means the amounts above. The
  page shows them, and `giftCards/purchaseGiftCard` refuses anything outside them, so a
  change takes effect on the next purchase without touching Webflow.
- **Class vouchers: Admin > Class Categories.** Edit a class type, switch on
  **Sell as a class voucher** and set the **Voucher price**. Only switched-on types
  are offered, at that price. Switching one off keeps its price for next time. The type's
  first pool image is shown next to it on the page, if it has one.

## What a buyer sees

1. Picks **A gift card** (one of the amounts from Settings, or **Other amount**) or **A class**,
   which lists every class type that is switched on with its voucher price. "A class" is hidden
   when no type is on. Links to `/gift-cards#give-class` and `/gift-cards#give-gift-card` open the
   form on that gift, also when clicked on the page itself.
2. Fills in what it says: To, From and an optional message (up to 300 characters).
3. Chooses how they will get it: **I will give it to them** (the default; the buyer gets it to
   print) or **Email it to them now**, which asks for their email.
4. Pays by card (Square card field, same as class registration).
5. Sees "Your gift card is on its way" (or "is ready"). No part of the code is shown: the
   card has a MAPLE code (see "The code" below), whose last 4 characters would be the whole
   code.

Emails (templates in `tools/seed-email-templates.ts`):

| Template | To | Has the full code |
|---|---|---|
| `gift-card` | whoever "Send it to" names | yes, as `MAPLE 2026 ###` |
| `gift-card-purchase-confirmation` | the buyer, only when it went to the recipient | no, and no last 4 for a MAPLE code |
| `gift-card-refund-needed` | `ADMIN_ALERT_EMAIL`, only if a refund failed | no |

### Printing it yourself: the gift certificate link (#371)

When the buyer picks **Me, so I can print it**, the `gift-card` email leads with a
**Print your gift card** (or class voucher) button. It opens `/gift-card#<token>` on the admin app (a
public page, no sign-in), which draws the gift on one US Letter page (`PersonalGiftPage`): the
names and message, the code, a barcode for the register and a QR code. A class voucher shows the
class type and its first pool image instead of an amount. **Print or save as PDF** opens the
browser's print window. The card drawn in the email stays as the fallback, and is the only option
when the link could not be made (see below). Stock printed for the shop keeps Katie's certificate
(`GiftCertificatePage`).

How the link is kept safe, since the page shows a code that spends like cash:

- The token is the card id plus 192 random bits. Only a SHA-256 hash of the random part is
  stored, as `printLinkHash` on `giftCardPurchases/{giftCardId}`; the admin never sees it.
- The token is in the URL's `#fragment`, which browsers never send to a server, so it is
  not in Vercel's request logs or any `Referer`. The page posts it in the body of
  `giftCards/getPrintableGiftCard`, which nothing logs.
- The route reads the code from Square on each open; it is never stored. Each open logs
  `gift_card_print_link_opened` with the card id only. Every bad link gets the same answer
  (`gift_card_print_link_rejected`, no id), so it cannot be used to probe card ids.
- A card refunded or turned off from the admin can no longer be printed.
- Throttled per IP like a code lookup. App Check is `monitor`: the admin app has no App
  Check, and a buyer has to be able to open it from any browser.

Anyone with the link can see the code, just as anyone with the email can. Cards sent
straight to the recipient get no link. No link is made when `ALLOWED_ORIGINS` has no admin
app address or the purchase record could not be written (without the record the link
could not be checked).

**Why a page and not a PDF file or attachment:** the page reuses the exact certificate
component Katie prints, with no PDF library in the `maple-square` bundle (cold start is a
per-codebase cost, see ADR-031), and the code is read live instead of sitting in a stored
file. An attachment was ruled out for the reason #363 dropped the `.ics`: iCloud's filter
rejected a confirmation email carrying one, and a gift card email that never arrives is
far worse than a missing calendar entry. An attached PDF would also be a second copy of
the code, in a file that gets forwarded and saved.

**The templates must be seeded before the page goes live:**
`npx tsx tools/seed-email-templates.ts` (dev) and `npx tsx tools/seed-email-templates.ts --prod`.
After changing only these, add `--only=gift-card,gift-card-purchase-confirmation` so no other
template is touched. Merging does not load templates: someone has to run the script.

## Embedding it in Webflow

Add the **Gift Card** component (from the "Maple & Spruce Components" library) to the gift
card page. Props:

| Prop | Value |
|---|---|
| Square App ID | the Maple & Spruce production app id (same as the Class Registration component) |
| Square Location ID | the Maple & Spruce location id (same as Class Registration) |
| Environment | `prod` (or `dev` on staging) |
| Class ID (optional) | a class whose type to preselect under "A class"; usually left empty |
| Heading | the page's h1; default "Give the gift of making" |
| Intro | the line under the heading |
| Fine print | small text under the form (never expires, not for Music Together) |

Heading, intro and fine print are props so they are in the server-rendered page HTML; the
page itself only needs nav, this component and the footer. After a purchase only the
heading stays.

A class voucher is for a **class type**, not a single class. To sell one from a class page,
link to the gift card page with `?giftClass=<classId>` (for example a "Give this class as a
gift" button). The URL wins over the prop. The page opens on "A class" with that class's
type picked when the type is switched on, or on the picker when it is not. If no type is on
at all, it says so and offers dollar amounts. Old links keep working the same way.

The voucher's value is the type's voucher price at the moment of purchase. The card
records the class type (`classCategoryId`, with the type's name as `className`, plus the
`classId` when it came from a class link), so class checkout (#301) can cover the class and
its sales tax when it pays for a class of that type (see "A class voucher at class
checkout" below). Emails describe it as "One Pottery class at Maple &
Spruce".

After changing the component code, the library has to be re-shared to Webflow and the site
published, or the old widget keeps running.

## What Katie must turn on in Square

- **Gift cards** enabled on the Maple & Spruce Square account (Square Dashboard > Gift Cards).
  This is the M&S account only; Music Together is a separate Square account and is not used.
- **eGift cards**: our page makes the card itself through the API, so Square's own eGift
  storefront does not need to be on, but Square must allow digital cards on the account.
- The gift card terms (#296) should be live on the site, since the email says the card never
  expires.

## How money moves

One Square order per purchase, with a single `GIFT_CARD` line ("Gift card", or "Class
voucher: Pottery") and **no tax** (gift cards are
taxed when spent, not when sold). The buyer's card pays that order; then the card is created
and activated against the order line, so Square records the sale as a gift card sale and the
balance appears on the card. The order's `referenceId` starts with `giftcard-`. The POS
capture worker ignores it because the line has no catalog item.

The card is made with a MAPLE code, the same kind a printed certificate has. The codes a
purchase tries are drawn from the browser's request key, so a retried request tries the same
codes with the same Square keys and gets back the card already made, never a second one. When
Square already has a card with a code, the next one is drawn (up to 10).

If the payment succeeds but Square cannot create or activate the card, the payment is
refunded in full and the buyer is told so. If that refund also fails, Katie gets the
`gift-card-refund-needed` email and must refund in the Square Dashboard.

## Logs

`gift_card_purchased`, `gift_card_payment_failed`, `gift_card_purchase_refunded`,
`gift_card_refund_failed`, `gift_card_purchase_record_failed`, `gift_card_email_failed`,
and for the print link `gift_card_print_link_opened`, `gift_card_print_link_rejected`,
`gift_card_print_link_failed`. None of them contain the card code or the link.

## Katie: two more things the admin Gift Cards page can do (#310)

Both are admin only, under **Money > Gift Cards**.

### Make a register card a class voucher

For an eGift card sold at the register as a gift for a class.

1. Sell the eGift card at the register as usual. Square takes the money there.
2. On the Gift Cards page, open the card (newest at the top, or search its last 4).
3. Click **Make it a class voucher**. It only shows on an active card that is not
   already recorded (bought online, given free, or already a certificate).
4. Choose the class type. Add To, From and a note if you like.
5. Click **Make it a class voucher**. The card now shows a "Class voucher" box.
6. Click **Show and copy code** and paste it into the Canva certificate.

**What changes:** only our record. The card, its balance and its code stay exactly as
they are in Square. The certificate is worth what was put on the card when it was sold
(read from the card's Square history), not what is left on it. That is the value class
checkout measures its cover against (#301).

### Give a free card

For a raffle prize, a thank-you or a make-good.

1. Click **Issue a gift card** at the top of the page.
2. Choose **A dollar amount** ($5 to $500, whole dollars) or **A class** (choose the class
   type, then enter what goes on the card, usually the class price).
3. Say why the studio is giving it (required). Add To, From and a note if you like.
4. Click **Give gift card**. The dialog says "Gift card ending 1234 is ready".
5. Click **Show and copy code** for the certificate.

**How the value moves:** no money comes in. Square makes the card and loads it with an
`ACTIVATE` that has no order and no payment (its reference is `comp-…`). The card spends
like any other; when it is spent, the studio is out that amount. It does not show in Square
as a gift card sale.

**Logged:** `gift_card_issued` with the card id, value, who gave it and why, never the
code. The card's record (`giftCardPurchases`, `source: 'issued'`) keeps the reason, so the
card dialog shows "Given free by the studio" with it.

If Square cannot make or load the card, the dialog says nothing was given; trying again
from the same dialog reuses the same card, so it never makes two.

## Printed gift certificates (#314, #332)

A stack of certificates for the shop, printed from the admin page. Each one is a real
Square gift card with **no money on it** until it is sold. The register puts the money on
it at the sale, so a certificate that walks out of the drawer unsold is worth nothing.

### The code

A printed certificate's code, and a card bought on our gift card page, is `MAPLE`, the year,
and three digits drawn at random, for example `MAPLE 2026 ###`. A certificate prints it with
spaces for reading and as a barcode of the same 12 characters for scanning. The three digits
are never in order, so one card does not give away the next. If Square already has a card
with the code drawn, another is drawn (up to 10 tries; then this year's codes may be nearly
used up). Printed and online cards share the pool of up to 1,000 codes a year. Cards Square
numbers itself (eGift cards sold at the register, free cards, replacements) keep Square's own
16-digit number.

**Never show "ending in" for a MAPLE code.** The prefix and year are fixed, so its last 4
characters are the whole code. The pages, emails and admin show a MAPLE card without them
(`MAPLE ••••` in the admin list); use `giftCardLast4` and its helpers in
`@maple/ts/domain` wherever a card is named. A MAPLE card cannot be found by the last-4
search; find it by its customer.

**The tradeoff:** 1,000 codes a year are far easier to guess than Square's numbers. That is
fine at the register, where a person reads the certificate and an unsold one holds nothing.
Online, wrong numbers are limited (see "Wrong gift card numbers" below).

### Printing a batch

1. On **Money > Gift Cards**, click **Print gift certificates**.
2. Choose the design (today: stained glass leaves), then **A dollar amount** ($5 to $500,
   whole dollars) or **A class** (only class types with vouchers switched on, at their
   voucher price), and **How many** (1 to 50).
3. Click **Make N and print**. Square makes every card (with nothing on it), then the print
   view opens.
4. Click **Print**. Use US Letter paper at 100% scale with background graphics on. One
   certificate per page: the amount (or "One Pottery class"), "Gift Card", the code, the
   barcode, the logo, and a QR code to the upcoming classes page.

If Square makes only some of a batch, the dialog says how many and offers **Try again for
the rest** (the same batch) or **Print the N ready**. A printed batch can be opened again
from any of its cards ("Open this batch to print it again"); each opening reads the codes
from Square and is logged.

### Selling one at the Square iPad

1. Tap **Gift Cards**, then **Check Balance**.
2. Scan the barcode on the certificate, or type the code (`MAPLE`, the year, the three
   digits).
3. Load the amount printed on the certificate.
4. **Add the customer** to the sale: their name, email or phone. This is what lets the admin
   page say who bought it and find it later if it is lost.
5. Charge as usual. Hand over the certificate.

Square books this as a gift card sale (no sales tax: gift cards are taxed when they are
spent), with the customer on the order. Nothing needs doing on the admin page.

> Not yet confirmed against the live register: that the Square iPad will load a card our
> system created with a `MAPLE` code (Katie is testing this). If it will not, nothing is lost:
> the certificates hold no money.

The old **"Gift certificate" item** in the Square item library is not needed any more. The
catalog sync still skips an item with that name, so leaving it there is harmless.

### What the admin page shows, before and after

| | Before the sale | After the register loads it |
|---|---|---|
| Status in the list | **Not sold yet** | Active |
| Balance | $0.00 | What was loaded, then less as it is spent |
| Totals | counted in **Printed, not sold yet** (a number of certificates, no dollars) | its load counts in **Sold this month**, its balance in **Owed to customers** |
| Card dialog | "Printed certificate for $X. It has no money on it until it is sold at the register." | "Sold at the register on <date> to <name> · <email> · <phone>", read live from Square |

The buyer line comes from the card's first activation (or first load) in Square: its order,
and the customer Katie added to that order. If no customer was added it says "No customer was
added at the register." Customers Square links to the card itself are listed too. None of this
is stored in Firestore; it is read from Square each time the dialog opens, admin only.

## Finding a card by its customer (#332)

The search box on the Gift Cards page takes the **last 4 digits** of a card (filtered on the
page, as before) or a customer's **name, email or phone** (searched in Square):

- An email or a phone number uses Square's customer search, which matches part of either.
- Square cannot search customers by name, so a name is matched against the **2,000 most
  recently created** Square customers, word by word ("ash rob" finds a Robin Ashfield). An
  older customer is still found by email or phone.
- At most **10** customers are matched. For each, the page lists every card Square links to
  them, however old, plus every card one of their orders loaded in the **last 2 years** (from
  the gift card activations and loads of those two years).

The search is logged with counts only, never what was typed.

## Replacing a lost card (#332)

1. Find the card: search the customer's name, email or phone, or the last 4 if they have it.
2. Open it and click **Replace lost card** (admin only; shown on an active card with money on
   it).
3. The confirm dialog shows the balance that will move and says the old card will stop
   working for good. Click **Replace card**.
4. The dialog says "New card ending NNNN holds $X". Click **Show and copy code** to put it on
   a fresh certificate (or email it).

**How the money moves.** Square's own balance transfer cannot be made through the API, so the
move is made of activities it can:

1. Make a new digital card (nothing on it).
2. Record it: `giftCardPurchases/{newId}` with `source: 'replacement'`,
   `replacesGiftCardId` and the amount, before any money moves.
3. Take the balance off the lost card (`ADJUST_DECREMENT`, reason `SUPPORT_ISSUE`).
4. Put it on the new card (`ACTIVATE` with the amount and no order, reference `repl-…`).
5. Turn the lost card off (`DEACTIVATE`).

The balance comes off the lost card **before** it goes on the new one, so a failure never
leaves the money on both. What each failure leaves:

| Fails at | Where the money is | What to do |
|---|---|---|
| 1 or 2 | on the lost card | try again |
| 3 | on the lost card (Square refuses to take more than is there) | try again |
| 4 | on neither card for the moment; the amount is in our record and in the lost card's Square history | try again: it finishes and puts it on the new card |
| 5 | on the new card; the lost card holds $0 | try again to turn it off |

Trying again is always safe: it finds the replacement already started for that card and
carries on, and every Square call reuses its key, so nothing is moved twice. An unspent class
voucher's replacement is still a voucher for the same class type; a partly spent one's is a
dollar card. The move is not a sale: it is left out of "Sold this month".

**Logged:** `gift_card_replaced {oldId, newId, balanceCents, uid}` and
`gift_card_replace_failed {step, …}`. Never a code.

## Refunding or turning off a card

On a card's dialog, under **Refund or turn off** (admin only, `giftCards/closeGiftCard`):

- **Refund and turn off**: a card bought on the website (our record has its Square payment)
  with money on it. What is left goes back to the card that paid, and the card stops working.
  A card that was partly spent is refunded only what is left: that is the unspent money; what
  was spent paid for something. A card holding more than was paid online (topped up at the
  register) is refused: refund the top-up in Square first.
- **Turn off card**: any other active card. What is left is taken off and the card stops
  working. **No money is returned from here**: a card paid for at the register is refunded at
  the register or in the Square Dashboard.

The steps, in the order that keeps the money safe:

1. Record the closure on the card's record (`closure`: kind, amount, who, when), before any
   money moves. A second click or a retry uses the same amount, even once the card is empty.
2. Take what is left off the card (`ADJUST_DECREMENT`, reason `SUPPORT_ISSUE`).
3. Refund only: refund that amount on the original payment.
4. Turn the card off (`DEACTIVATE`).

| Fails at | Where the money is | What to do |
|---|---|---|
| 1 or 2 | on the card, as before | try again |
| 3 | off the card, not yet refunded; the record holds the amount | **Finish refund** on the card |
| 4 | handled; the card holds $0 but is not turned off | try again to turn it off |

Every Square call is keyed by the card, so trying again never refunds or takes money twice.
A refund stopped part way shows **Finish refund** on the card. A finished one shows "Refunded
$X and turned off on <date>". Printed certificates that were never sold hold nothing and are
not offered: throw them away.

**Logged:** `gift_card_closed {giftCardId, mode, amountCents, refundedCents, uid}` and
`gift_card_close_failed {step, …}`. Never a code.

## A class voucher at class checkout

While everything it was sold with is still on it, a class voucher pays for **one class of its type
in full, sales tax included**, whatever the class costs by then. The studio covers any difference,
as a "Class voucher" discount on the Square order. Logic: `classCertificateCushionCents`.

- **Once any of it is spent, it is ordinary gift card money** and the studio covers nothing.
  Otherwise it could be spent in the shop and still buy a whole class. Replacing a partly spent
  voucher makes a dollar card for the same reason.
- **Cancelling the class** puts the money back, which makes it a whole voucher again.
- **One seat.** Extra seats on the same order are the family's to pay.
- **Never a private hour**, which is one price for a whole group.
- **The instructor is paid on the full class price.** The studio absorbs the cover.

The discount is taken before tax (that is how Square applies an order discount), so it is
sized to bring the class *and its tax* down to what is on the card. Example: a $40
voucher on a $45 class at 6% covers $7.26, so $37.74 plus $2.26 tax is exactly $40 and
nothing is left to pay. A price whose tax would land on exactly half a cent is skipped, so the
total is right however Square rounds.

**Changing a voucher's price** in Admin > Class Categories only affects new sales. Every voucher
already sold still covers a full class, so keep each class type to classes of about one price.

## How it is counted

- **Owed to customers:** every active card's balance. Printed certificates are pending until
  sold, so they are not in it.
- **Sold this month:** money loaded since the 1st, except free cards' first load, replacements,
  and certificates printed pre-loaded under #314 (loaded with no order).
- **Given free this month:** free cards' first load.
- **Printed, not sold yet:** printed certificates still pending (a count).

## Wrong gift card numbers

Paying for a class online with a gift card (#301) is on (the Registration widget's Gift Cards
setting in Webflow is `show`). Wherever the public types a gift card number
(`previewGiftCardForClass` and `createRegistration`), numbers that match no card are counted,
on top of App Check and the per-IP request throttle:

| Counted against | Allowed per hour | Then |
|---|---|---|
| the visitor's address | 5 wrong numbers | that visitor is refused for the rest of the hour |
| the registration's email | 5 wrong numbers | refused for that email |
| everyone | 40 wrong numbers | gift card lookups pause for everyone for the rest of the hour |

A refused visitor is told: "Too many gift card numbers didn't match. Please try again in an
hour, or pay by card." Paying by card always still works. A real card that is empty or turned
off is not counted. Counters are in `requestThrottles` (hashed, doc-id reads only) and fail
open. Limits: `THROTTLE_LIMITS.giftCardWrongCode`; logic: `GiftCardWrongCodeLockout`.

## Logs

`gift_certificates_printed` (batch id, count, value, who), `gift_certificate_print_failed`
(batch id, place in batch, step), `gift_certificate_batch_revealed` (batch id, count, who),
`gift_certificate_batch_reveal_failed`, `gift_card_buyer_viewed` (card id, whether a sale and
customer were found, who), `gift_card_customer_search` (how it searched, counts, who),
`gift_card_replaced` and `gift_card_replace_failed`, `gift_card_closed` and
`gift_card_close_failed`. None contain a code or a customer's
details.
