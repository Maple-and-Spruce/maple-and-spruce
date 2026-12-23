# Two-step launch

**Step 1 (live since 2026-12-22):** new homepage, Upcoming Classes, Calendar and class page, with the new header, menu and
footer on the other Maple & Spruce pages. Music Together pages keep their own header.
**Step 2:** each remaining page as it is built, in any order. Shop and Music went live on 2026-12-22.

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

Redirects added: `/home-new` to `/`, `/calendar-new` to `/calendar`.

## Undo

Backup taken just before launch: 2026-12-22 23:50 UTC, id `6b2b0ce4ee1e14512646ced2`.

- **Menu (and Upcoming Classes) or class page only:** paste the matching file from `before-launch/` into its embed, publish.
- **Homepage:** take "Old Home" out of draft, choose "Make home" in its page settings in the Designer, publish.
- **Calendar, Shop or Music:** swap the two addresses back, publish.
- **Everything:** restore the backup, then publish. This also loses any Webflow edits made since.

Backup before Shop and Music: 2026-12-23 00:34 UTC, id `6b2b1721befbe839f6f9afbe`.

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
