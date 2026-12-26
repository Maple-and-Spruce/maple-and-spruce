# New homepage: the three embeds

Source of three HtmlEmbeds on the Webflow homepage, live since 2026-12-22. They sit in shared
components, so every page with the new menu uses the same copy. The rest of the homepage is
native Webflow elements with `hm-*` classes. To change one, edit it here, then paste it into its
embed.

| File | Where | What |
|---|---|---|
| `banner.html` | top of `hm-page` | "Hear what's coming up", with the email box from a tablet up |
| `contact-button.html` | end of `hm-bar` | Speech bubble on phones and tablets, "Contact" on computers |
| `menu-and-sheets.html` | end of `hm-page` | The phone menu, the news and contact panels, and the page's script |

Sign-ups and the news list come from the `newsletter` function: see
`docs/guides/newsletter-signup.md`.

**Main action on phones:** the `DO` list in `menu-and-sheets.html` gives a page its own green button in the bottom bar, with
the menu as a round button beside it, as on class pages. Add a page there when it has one main thing to do, and keep the
words true to the page. The bar steps aside while the page's form fills the screen.
