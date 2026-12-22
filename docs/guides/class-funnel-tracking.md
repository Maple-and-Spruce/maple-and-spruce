# Class funnel tracking and the class page test

Measures two steps between landing on `/upcoming-classes` and registering, so the redesigned
page can be compared with the current one.

| Step | dataLayer event | Fired by | Carries |
|---|---|---|---|
| Chose a class | `select_item` | `webflow-embed.html` on `/upcoming-classes` | class slug and name, `page_version` |
| Started registering | `begin_checkout` | `RegistrationWidget`, first change to any field, once per page | class id, name, price |

Neither carries anything a visitor typed, and neither is sent to the Meta Pixel.

**Before this, neither step was measured.** `view_item` and `add_to_cart` already reach the
dataLayer, but the GTM container only forwards `generate_lead` to GA4, and `add_to_cart` fires when
someone submits payment, not when they start.

## Turning it on

Events reach GA4 only after all three steps. Do them in this order:

1. Merge and deploy, then accept the Webflow library update.
2. Paste the updated `webflow-embed.html` into HtmlEmbed `669fad2a-29f5-7aac-40a7-5c949c2d33d5`
   and publish.
3. In GTM (`GTM-P5NDCZSX`), add one GA4 event tag for `select_item` and `begin_checkout`, with
   "Send Ecommerce data" from the data layer and `page_version` as a parameter. Register
   `page_version` as a custom dimension in GA4.

Check it in GTM Preview: click a class, then type in the form. Collect two weeks before the test.

## The test

- **Split:** in the embed. Webflow Optimize is not on this plan, and the embed already builds the
  list at runtime, so it can draw either version on the same URL. Each browser is assigned once
  and remembered in `localStorage`; `page_version` says which version it saw.
- **Number:** visitors who land on `/upcoming-classes` and choose a class. About 22% now
  (411 of 1,830, 2026-09-22 to 2026-12-20, counted as opening a class page).
- **Length:** six weeks. At about 610 visitors a month that can show a rise to about 31%.
- **Undo:** fewer visitors choose a class, or registrations clearly drop.
- **No clear difference is an answer.** Smaller gains can't be proven at this traffic.
