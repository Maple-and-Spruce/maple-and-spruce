# New homepage: the three embeds

Source of the three HtmlEmbeds on the Webflow draft page `/home-new`. The rest of that page is
native Webflow elements with `hm-*` classes. To change one, edit it here, then paste it into its
embed.

| File | Where | What |
|---|---|---|
| `banner.html` | top of `hm-page` | "Hear what's coming up", with the email box from a tablet up |
| `contact-button.html` | end of `hm-bar` | Speech bubble on phones and tablets, "Contact" on computers |
| `menu-and-sheets.html` | end of `hm-page` | The phone menu, the news and contact panels, and the page's script |

Sign-ups and the news list come from the `newsletter` function: see
`docs/guides/newsletter-signup.md`.

**Before this page goes live**, take the typed-in newsletters out of `#hmb-items` and hide
`#hmb-feed` until the live list has loaded. They are there so the draft can be judged before the
function is deployed.
