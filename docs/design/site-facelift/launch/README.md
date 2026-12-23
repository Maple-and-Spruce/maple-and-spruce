# Two-step launch

**Step 1 (live since 2026-12-22):** new homepage, Upcoming Classes, Calendar and class page, with the new header, menu and
footer on the other Maple & Spruce pages. Music Together pages keep their own header.
**Step 2:** each remaining page as it is built, in any order.

## What is live and where

| Piece | Where in Webflow |
|---|---|
| Header, menu, footer on old pages | `maple-nav` component: `<template id="ns-shell">` and an embed (`menu-switch.html`) |
| Upcoming Classes | Embed before the hero (`../upcoming-classes/`); wakes with the menu |
| Class page | Classes template: `<template id="cn-shell">` and an embed (`../class-page/`) |
| Homepage | Page `6b2adcc1c71bd8f7d7f7d630`; the previous one is the draft "Old Home" (`691a5d6d07ba1bf4714e82c7`) |
| Calendar | Page `6b2af22d667eabd5f10565e8`; the previous one is the draft `calendar-old` (`69c1bd8c7489a9b3f88f314f`) |

Redirects added: `/home-new` to `/`, `/calendar-new` to `/calendar`. The menu script still maps those two links on the test
site only; the redirects make that harmless.

## Undo

Backup taken just before launch: 2026-12-22 23:50 UTC, id `6b2b0ce4ee1e14512646ced2`.

- **Menu (and Upcoming Classes) or class page only:** paste the matching file from `before-launch/` into its embed, publish.
- **Homepage:** take "Old Home" out of draft, choose "Make home" in its page settings in the Designer, publish.
- **Calendar:** swap the two addresses back, publish.
- **Everything:** restore the backup, then publish. This also loses any Webflow edits made since.

## Known limits

- If the signup service is down, the Tally form takes over. On old pages that backup does not carry ad-tracking details.
- Pages shorter than the screen show white below the new footer on a computer.
- The shorter signup form is separate work and is not needed for step 1.
