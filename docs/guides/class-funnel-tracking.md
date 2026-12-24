# Class funnel tracking

Measures two steps between landing on `/upcoming-classes` and registering, so the redesigned
page can be compared with the current one.

| Step | dataLayer event | Fired by | Carries |
|---|---|---|---|
| Saw the list | `view_item_list` | `webflow-embed.html`, on load | `page_version` |
| Chose a class | `select_item` | `webflow-embed.html` on `/upcoming-classes` | class slug and name, `page_version` |
| Started registering | `begin_checkout` | `RegistrationWidget`, first change to any field, once per page | class id, name, price |

None of them carries anything a visitor typed, and none is sent to the Meta Pixel.
`view_item_list` is the denominator: it says how many visitors saw each version.

**Before this, none of it was measured.** `view_item` and `add_to_cart` already reach the
dataLayer, but the GTM container only forwards `generate_lead` to GA4, and `add_to_cart` fires when
someone submits payment, not when they start.

## Turning it on

Events reach GA4 only after all three steps. Do them in this order:

1. Merge and deploy, then accept the Webflow library update.
2. Paste the updated `webflow-embed.html` into HtmlEmbed `669fad2a-29f5-7aac-40a7-5c949c2d33d5`
   and publish.
3. In GTM (`GTM-P5NDCZSX`), add one GA4 event tag for `view_item_list`, `select_item` and
   `begin_checkout`, with
   "Send Ecommerce data" from the data layer and `page_version` as a parameter. Register
   `page_version` as a custom dimension in GA4.

Check it in GTM Preview: click a class, then type in the form.

## The test was dropped

The photo wall launched for everyone on 2026-12-22 with the new site design, so there is no side-by-side comparison.
Compare with the weeks before launch instead, and allow for season and which classes were on offer.

- **Starting point:** about 22% of visitors to `/upcoming-classes` chose a class (411 of 1,830, 2026-09-22 to 2026-12-20,
  counted as opening a class page).
- **Label:** the photo wall is recorded as `preview_grid`, because the new design turns it on through `?classpage=grid`.
- **Read it with care:** on the photo wall, choosing a class is one tap and stays on the page, so a rise in `select_item`
  alone is not enough. Watch `begin_checkout` and registrations.
- `TEST_ON` and the random split are still in `webflow-embed.html`, unused.
