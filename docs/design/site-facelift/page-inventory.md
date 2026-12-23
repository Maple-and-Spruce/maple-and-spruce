# Site facelift: every page and topic

Audited 2026-12-22 against the live site (110 sitemap addresses, all Webflow pages) and the
13 phone designs. "People" is distinct visitors from the GA4 BigQuery export,
2026-09-22 to 2026-12-21.

Every Maple & Spruce page went live in the new design on 2026-12-22 (see `launch/`); Music Together pages keep their own
look. The lists below are the audit as it stood before that.

## Pages with no new design yet

| Page | People | Plan |
|---|---|---|
| Class page (`/classes/*`, 70 addresses) | 1,729 | Phone design ready 2026-12-22. The shorter sign-up form changes `RegistrationWidget`; payment itself stays as is. |
| `/calendar` | 326 | Phone design ready 2026-12-22. Today the page opens on the 1st of the month, so past events come first, with a tall blank area below. |
| `/past-classes` | 60 | Same tile style as Upcoming Classes |
| `/pattern-scaling-tool` | 49 | Restyle only |
| `/gift-cards` | 26 (new in December) | Restyle; payment form untouched |
| Teacher pages (`/instructors/*`, 5) | 21 | One simple layout |
| Artist pages (`/artists/*`, 4) | 3 | Same layout as teachers |
| `/music-together-demo` | 17 | Own Music Together look; tidy only |
| `/music-together-interest`, `-calendar`, `-policies`, `-manage-payment` | 4 to 10 each | Own Music Together look; tidy only |
| Music Together session, class and demo item pages | not measured | Check they are reachable; tidy only |
| `/craft-club-join`, `/craft-club-manage`, `/cancel` | 5 to 7 each | One shared simple form layout |
| `/signup` | not seen | One shared simple form layout |
| `/cancellation-policy`, `/privacy-policy` | 14, 4 | One shared reading layout |
| 404 and password pages | not measured | Short page with the six choices |
| `/blog` and post pages | not seen | Hide until there are posts |

Fold in, with redirects: `/classes` into `/upcoming-classes`, `/our-artists` into `/shop`,
`/gallery` into `/our-story`.

## Topics on the live site that the new designs dropped

Put back in the designs on 2026-12-22, apart from the "worth a line" details that are
marked (open).

Must go back in:

- **Lessons (children and adults):** link to the Studio Policies; every student needs a signed copy.
- **Lessons for adults:** Hope Scholarship covers music lessons generally, not only Suzuki.
- **Music Together:** its own email and phone (it is a separate business), the policies link,
  what happens if a class is missed, half off additional children.
- **Private events:** link to the Event Policies, to read before booking.
- **Craft classes:** full refund up to two weeks before, the waiver, one-session versus
  multi-week classes, what to do when a class is full.

Worth a line each:

- **Lessons for children:** what the Suzuki method is, daily practice, a violin loan may be
  possible, one of few Suzuki guitar programs in the country (open).
- **Fiddle repair:** no bow rehairing, violins only, repaired fiddles for sale, the
  apprenticeship video (open).
- **Jams:** come just to listen; the shared tune book.
- **Visit:** how musicians can get involved (open).
- **Craft Club:** materials are paid for separately.

## Out of date or conflicting on the live site

- Shop, Our Story, Contact and Home still talk about opening in May 2026.
- Home still advertises the fall Music Together session; classes begin in March.
- `/classes`: stained glass series says "6 weeks" and "four sessions";
  Open Studio Socials are still promoted (check they still run).
- Groups: Private Events says up to 20 people, Contact says 5 to 30.
- `/private-events` has the Craft Classes page's search description.
- Studio and Event Policies are Google Docs. Better as pages on the site.
