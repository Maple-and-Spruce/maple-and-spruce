# Waitlist follow-up

Tells people who joined a class waitlist about open classes in the same category. The portal
finds the matches; Katie sends the email. Nothing goes out on its own.

## For Katie

1. A **Waitlist** row appears in the Home Inbox when past waitlisters match an open class.
   The same page is always at Classes → **Waitlist follow-up**.
2. Untick anyone you would rather not email, press **Review email**, then **Send**.
3. "Mark done" on the Inbox row hides it until someone new joins a waitlist or a new class is
   published in that category.

## Who is listed

The rules are `buildWaitlistFollowUps` in `libs/ts/domain/src/lib/waitlist-follow-up.ts`.

- Each signup gets one follow-up, ever. Signups older than a year are left alone.
- Left out: anyone who has booked in the category since signing up, holds a spot in one of the
  open classes, or opted out.
- An open class is published, taking registrations, has room, and has a website page. The email
  lists up to three, soonest first, and never the class they waitlisted for.
- Being told that a spot opened no longer deletes a signup. It is stamped `notifiedAt`, leaves the
  waitlist, and still counts as interest here. Signups deleted before this shipped are gone.

## The email

- Words: `waitlistFollowUpEmail` (domain library), shared by the preview and the email.
  Layout: the `waitlist-follow-up` template in `tools/seed-email-templates.ts`.
- It is marketing, so it carries the street address and a "Stop these emails" link to
  `/email-opt-out` on the portal's domain. Opt-outs are in `emailOptOuts`.
- Class links carry `utm_source=waitlist` and `utm_campaign=waitlist_follow_up`.
- Anyone who unsubscribed, bounced or reported spam in MailerLite is left out. Opening the page and
  sending both check. A match is copied to `emailOptOuts`, which also takes them off the Inbox
  count, and stays there even if they rejoin the newsletter later.
- If MailerLite cannot be reached the page still lists people, but Send refuses.

## Go live

Load the email template in each project. Until then, Send refuses and nobody is marked as emailed.

```bash
npx tsx tools/seed-email-templates.ts --only=waitlist-follow-up
npx tsx tools/seed-email-templates.ts --prod --only=waitlist-follow-up
```

The new waitlist wording reaches the website when the Webflow component library is updated.
