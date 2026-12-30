# New-class emails and the day-after email

Two things that follow from someone registering for a class.

## "Add me to your mailing list (every 1–2 weeks)" (#35, #37, #38)

1. The box is under the email field on the registration form, in both layouts. It is never ticked for
   the buyer.
2. The choice is saved as `marketingOptIn` on the registration, for the card form and for Square's
   checkout page. The registration in the portal shows "Asked to join the mailing list".
3. When the registration becomes `confirmed`, `sendRegistrationConversion` adds the buyer to MailerLite
   in the **Class Attendees** group (`marketing-opt-in.ts`). Free registrations count too.

Things worth knowing:

- **Someone who unsubscribed stays unsubscribed.** MailerLite answers 422 and it is logged without the
  address. To come back they use the newsletter form on the home page.
- **It is off in dev.** `MAILERLITE_ATTENDEES_GROUP_ID` is empty there, because dev and prod share one
  MailerLite account.
- **Past customers were not added.** They were never asked.
- **A sign-up is not lost when MailerLite is down.** Its answer is saved as `marketingOptInResult`
  (`added` or `refused`). The daily `sendClassReminders` job tries again for confirmed opt-ins from the
  last 30 days that have no answer (`retry-opt-ins.ts`).

## The day-after email

`sendClassReminders` (8 AM Eastern, prod only) emails each confirmed registration the morning after its
**last** session: thanks, the Google review link, and a link to the newsletter form unless they already
ticked the box. The morning-of reminder no longer asks for a review.

- **Everyone gets the same request.** Google forbids asking only happy customers, or offering a reward.
- **Once in 90 days per email address**, tracked by `followUpSentAt`.
- It has a "Stop these emails" link, shared with the waitlist follow-up (`emailOptOuts`).
- **The `class-follow-up` template must be loaded** in each project, or nothing is sent:

  ```bash
  npx tsx tools/seed-email-templates.ts --only=class-follow-up,class-reminder        # dev
  npx tsx tools/seed-email-templates.ts --only=class-follow-up,class-reminder --prod
  ```

- In dev, run it by hand with `triggerClassReminders`.
