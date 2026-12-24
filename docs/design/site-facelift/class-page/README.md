# Class page (new design)

`class-page.html` is an embed at the end of the Webflow **Classes template**. Live for everyone
since 2026-12-22. It runs after the current redesign script (`../../upcoming-classes-redesign/`)
and restyles what that script builds, so full, past, closed and private-hours classes keep their logic.

- The new banner, header, footer and menu sit in `<template id="cn-shell">`, which browsers do not render
  or run. The script copies them out when the new design is on.
- The registration form is not edited. Its shorter version needs a change to `RegistrationWidget`.
- To switch it off, see Undo in `../launch/README.md`.
