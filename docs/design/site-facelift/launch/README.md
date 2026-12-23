# Two-step launch

**Step 1 (live since 2026-12-22):** new homepage, Upcoming Classes, Calendar and class page, with the new header, menu and
footer on the other Maple & Spruce pages. Music Together pages keep their own header.
**Step 2 (live since 2026-12-22):** every remaining Maple & Spruce page. Shop and Music went first, the rest that evening.

## What is live and where

| Piece | Where in Webflow |
|---|---|
| Header, menu, footer on old pages | `maple-nav` component: `<template id="ns-shell">` and an embed (`menu-switch.html`) |
| Upcoming Classes | Embed before the hero (`../upcoming-classes/`); wakes with the menu |
| Class page | Classes template: `<template id="cn-shell">` and an embed (`../class-page/`) |
| Homepage | Page `6b2adcc1c71bd8f7d7f7d630`; the previous one is the draft "Old Home" (`691a5d6d07ba1bf4714e82c7`) |
| Calendar | Page `6b2af22d667eabd5f10565e8`; the previous one is the draft `calendar-old` (`69c1bd8c7489a9b3f88f314f`) |
| Shop | Page `6b2b158afeb43e099d481bf0`; the previous one is the draft `shop-old` (`69b953cac3c2370941ac12e6`) |
| Music | Page `6b2b158a9d8245af21c52c20`; the previous one is the draft `music-old` (`691a5d6d07ba1bf4714e82b6`) |
| Music Lessons | Page `6b2b24190d539fdb361b74b2`; the previous one is the draft `music-lessons-old` (`69b952ce4c78f3f472ae00d8`) |
| Suzuki | Page `6b2b241a0d539fdb361b755c`; the previous one is the draft `suzuki-old` (`6a8121726dcaab116295dd6f`) |
| Old-Time Jams | Page `6b2b241b1f43d2a0c8f10a1d`; a new page |
| Fiddle Repair | Page `6b2b241b8f56329c1ed4dd2f`; the previous one is the draft `fiddle-repair-old` (`692b654fd31f19546008186f`) |
| Visit and Contact | Page `6b2b241b4e83f4bbf40b2efa`; the previous one is the draft `contact-old` (`691cafca5d96507f5efbfc2d`) |
| Our Story | Page `6b2b241cf3011447e6648f57`; the previous one is the draft `our-story-old` (`69ac307dea33d4cf7494c1ac`) |
| Private Events | Page `6b2b241c3efd5bb780b58602`; the previous one is the draft `private-events-old` (`69d6944c9a6c004e7bf959ed`) |
| Craft Club | Page `6b2b241ecfbb7a945edacf86`; the previous one is the draft `craft-club-old` (`69303e61ab4c896b78094867`) |
| Smaller pages (Past Classes, Gift Cards, policies, teachers, forms) | Their old content, restyled by `menu-switch.html` |
| Page not found | Page `69ba184fe75d7fd25196642b`; the old content is hidden on it |

Sources for the pages from Music Lessons down are in `../pages/`, except Our Story: it names visiting teachers
who are also customers, so its text lives only in Webflow. Retired and in draft: Gallery
(`69aa23b36da59a87f7649aca`), Our Artists (`69ac2f8e97e9f0dba9769ca8`), Blog (`69fc89dfe1901bc22d02e005`, until there are posts).

Redirects added: `/home-new` to `/`, `/calendar-new` to `/calendar`, `/gallery` to `/our-story`, `/our-artists` and
`/artists/(.*)` to `/shop`. The artist template cannot be a draft; the redirect wins over it.

## Undo

Backup taken just before launch: 2026-12-22 23:50 UTC, id `6b2b0ce4ee1e14512646ced2`.

- **Menu (and Upcoming Classes) or class page only:** paste the matching file from `before-launch/` into its embed, publish.
- **Homepage:** take "Old Home" out of draft, choose "Make home" in its page settings in the Designer, publish.
- **Any other page:** swap the two addresses back, publish.
- **Everything:** restore the backup, then publish. This also loses any Webflow edits made since.

Backup before Shop and Music: 2026-12-23 00:34 UTC, id `6b2b1721befbe839f6f9afbe`. Backup before the remaining pages:
id `6b2b289aa265809b9359cdbe`.

## Swapping a page

A Webflow link set to a *page* follows that page when its address changes. Step 1 left two visible links on the Music
page, and hidden ones on 100 pages, pointing at the retired Calendar and homepage. So for every swap:

1. Rename the old page and set it to draft, give the new page its address, publish to the test site.
2. Run `python3 check-links.py <test site>`. Change any link it reports to a plain address such as `/music`.
3. Publish live, then run it again on the live site.

A publish takes a while to finish: leave a new page out of draft until it shows on the test site.

## Known limits

- If the signup service is down, the Tally form takes over. On old pages that backup does not carry ad-tracking details.
- Pages shorter than the screen show white below the new footer on a computer.
- The shorter signup form is separate work and is not needed for step 1.
