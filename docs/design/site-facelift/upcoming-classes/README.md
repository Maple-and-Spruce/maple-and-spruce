# Upcoming Classes (new design)

`upcoming-classes.html` is an embed just before the hero on `/upcoming-classes`. It wakes only when the new
menu does (`html.ns`, see `../launch/`). It turns on the "What to make / By date" photo wall that is already in
`../../upcoming-classes-redesign/webflow-embed.html` (through `?classpage=grid`, which it then removes from the
address) and matches it to the new pages.

While this is on, the A/B test in that script (`TEST_ON`) has no effect: everyone gets the photo wall, and its
analytics label is `preview_grid`.
