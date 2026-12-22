# Newsletter sign-up and news list

The redesigned site has its own email form instead of the Tally one, and shows recent newsletters
under it. Both use the `newsletter` function.

## Signing up: `newsletter/joinNewsletter`

1. The page posts the email, the campaign (`utm_*`) and Meta's cookies.
2. The address goes to MailerLite with no group, the same as Tally sign-ups. MailerLite has no
   automations (checked 2026-12-22), so nothing else happens there.
3. Meta gets a `Lead` with the same fields as the Tally sign-up. The page sends the browser half with
   the `eventId` from the answer, so Meta counts one.
4. Google Analytics gets `generate_lead` from the page only. A Tally sign-up sends it from the page
   **and** from `tallyLeadWebhook`, so expect fewer for the same number of sign-ups. Compare
   sign-ups in MailerLite, not in Analytics.

Things worth knowing:

- **Someone who had unsubscribed is put back on the list.** They asked to be.
- **The answer never says whether an address was already on the list.** Anyone can ask.
- **App Check is only monitored**, because Facebook's and Instagram's browsers often cannot get a
  token. Limits are 10 an hour per visitor and 3 an hour per address, and a hidden field catches
  bots.
- **If the function cannot be reached**, or a limit is hit, the page shows the Tally form instead, so
  the sign-up is not lost.

## The news list: `newsletter/getRecentNews`

The last 4 newsletters: subject, date and MailerLite's public web version. Only ones sent to **every**
subscriber are listed. A newsletter sent to a group or segment stays private, and so does one with a
merge tag in its subject. Each server asks MailerLite at most every 15 minutes, so a new one can take
that long to show.

## Why it is its own function

`publicSite` serves the site's other public reads, holds no secret and only reads. These need the
MailerLite key, and one of them writes.
