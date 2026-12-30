# Class texts

Customers can ask for texts when they register: a reminder on the day, and a thank-you with a Google
review link after class. Both are on top of the emails.

**Status:** the carriers approved us on December 30, 2026, and texts are on in prod. Dev stays off.

## How it works

1. Two boxes sit under the email box on the registration form, in both layouts, headed "Text me
   (optional)": "Class reminders" and "Ask me for a review of my class". They are never ticked for the
   buyer. There are two because the carriers want service and promotional texts agreed to separately.
   Ticking either shows the terms and makes the mobile number required.
2. The choices are saved as `textReminderOptIn` and `textReviewOptIn` on the registration, in the same
   write that holds the seat. The portal shows which texts they asked for.
3. The daily 8 AM `sendClassReminders` job sends the reminders (`class-texts.ts`) through Twilio
   (`@maple/firebase/twilio`).
4. The thank-you goes out **an hour after class when it ends by 6 PM**, from `sendClassThankYouTexts`,
   which looks every half hour. A class that ends later is thanked at 8 AM the next morning. For a
   class of several weeks, that is after the last session.

Things worth knowing:

- **Two texts per class, at most.** The form, the site's Text Message Terms and the campaign we register
  with the carriers all promise it. A class of several weeks gets a text before the **first** session
  only, though the reminder email goes out for every session.
- **Nobody is ever texted for a review twice.** A customer who was asked once, matched by phone number
  or email, is not asked again after a later class. The day-after email keeps its own 90-day rule, so
  someone who ticked the box can get both.
- **No texts for a gifted seat.** The number is the buyer's, and someone else is coming. The box goes
  away when the seat is marked as a gift; the reminder email still goes out.
- **Phone numbers never go to Meta**, not even hashed, from class or Music Together sign-ups. The
  privacy policy and the carriers' review both rest on that, so `@maple/firebase/meta-capi` has no
  phone field. The same goes for the pixels: keep "Phone number" off in Events Manager > Settings >
  Automatic advanced matching.
- **STOP is handled by Twilio.** It refuses to text that person again, and we count it as `refused`.
- **A thank-you that fails is tried again** at the next run, for up to 36 hours. A failed reminder is
  only sent if someone runs `triggerClassReminders` that day. After a timeout neither is tried again,
  because the text may have gone out.
- Each text is kept to 160 plain characters, so it is billed as one message.

## Turning it on

All done for prod. To switch texts off, empty `TWILIO_MESSAGING_SERVICE_SID` in
`.env.prod` and deploy.

There are two switches: the ids and the box.

1. The secret `TWILIO_API_KEY_SECRET` must exist in Secret Manager in **both** projects before this code
   deploys, even while texts are off. `defineSecret` is resolved at deploy time, and a missing value
   fails the whole maple-core batch. Any placeholder will do until step 3.
2. In Twilio: get the business and campaign approved, buy the number, and put it in a Messaging Service.
   Replies go to the shop's phone through the Twilio function `text-replies` (`/forward`), set as the
   number's webhook. It skips texts from the shop, so nothing loops. Create a
   restricted API key that can only create messages.
3. Put the key's secret in Secret Manager, `TWILIO_MESSAGING_SERVICE_SID` in `.env.prod`,
   and `TWILIO_ACCOUNT_SID` and `TWILIO_API_KEY_SID` in the GitHub repository variables of those names
   (GitHub blocks both in code; the prod deploy adds them). Deploy. Texts are off while any of the three is empty.
   A new key needs both: the variable and the secret, then a deploy with `deploy_all`.
4. In Webflow, set **Class Texts** to "show" on the Class Registration component, and publish.

Leave dev's values empty. To try it there, use Twilio's test credentials.

Change the fine print in `TextOptIn.tsx` only together with `/text-message-terms`, the privacy policy
and the registered campaign: the carriers compare them.
