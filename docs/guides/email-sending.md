# How the app sends email

Code writes a document to the `mail` collection. The `sendQueuedMail` function (maple-sync) sends
it through Gmail as katie@ and records the outcome on the document.

```typescript
await getDb().collection('mail').add({
  to: 'robin@example.com',              // or a list
  replyTo: 'music@example.com',         // optional
  template: { name: 'class-reminder', data: { ... } },   // or message: { subject, html, text }
});
```

Templates are Handlebars, stored in `email-templates` and loaded with
`tools/seed-email-templates.ts`. Values are escaped in the HTML part; use `{{{ }}}` for links.

## When something does not arrive

Look at `delivery` on the `mail` document:

| `delivery.state` | Meaning |
|---|---|
| missing | Not picked up. Gmail sign-in is failing (Firebase retries for up to a day), or the function is not deployed |
| `PROCESSING` | Sending now. If it stays, the function died mid-send, and the mail may or may not have gone |
| `SUCCESS` | Gmail accepted it. A bounce can still follow |
| `ERROR` | Not sent, or not confirmed. `delivery.error` says why. It is not retried, since it may have gone |

To send one again, add a new document with the same contents. The emulator never sends.

## Changing the Gmail password

Create a new app password on katie@'s Google account, then
`firebase functions:secrets:set SMTP_PASSWORD --project <project>` and run "Deploy on merge" with
`deploy_all`.

## Moving off the Trigger Email extension (#76)

Google stops maintaining Firebase Extensions on **2027-03-31**. Both senders can run at once: each
claims a mail in a transaction before sending, so whichever is first sends it and the other stops.
If our function cannot sign in, it claims nothing and the extension sends as before.

1. **Before merging,** copy the current app password into the secret our function reads. This prints
   nothing. Do it for `maple-and-spruce-dev`, then `maple-and-spruce`:
   ```bash
   P=maple-and-spruce-dev; gcloud secrets versions access latest --secret=firestore-send-email-SMTP_PASSWORD --project=$P | gcloud secrets create SMTP_PASSWORD --replication-policy=automatic --data-file=- --project=$P
   ```
2. ~~Compare the extension's settings with `send-queued-mail.ts`.~~ Done 2026-12-22 in both
   projects: same sender name, address and server.
3. **Merge,** and let the deploy finish.
4. **Check dev, then prod:** add a `mail` document addressed to yourself. Confirm it arrives once and
   the function's log shows `result: 'sent'` for some mail. Leave both running for a few days.
5. **Uninstall the extension** in dev, wait a day, then prod:
   `firebase ext:uninstall firestore-send-email --project <project>`. Send yourself one more.
6. Delete the old `firestore-send-email-SMTP_PASSWORD` secret, and this section.

**To go back** before step 5: delete the `sendQueuedMail` function. The extension carries on.
