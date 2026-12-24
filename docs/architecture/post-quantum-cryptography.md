# Post-Quantum Cryptography Inventory

> Where public-key cryptography sits in the platform, what we control, and what to do
> if RSA or elliptic-curve cryptography (ECC) is broken. Last reviewed 2026-12-03.

## Why this exists

In late November 2026, unconfirmed rumors said an AI lab had broken RSA-2048. Nothing
was published or confirmed. The broader risk is still real: quantum computers, or new
cryptanalysis, could break RSA and ECC. If that happens, attackers can forge signatures
and decrypt recorded traffic. This page records our exposure so the next scare takes
minutes to assess, not an afternoon.

## Summary

- **Our code uses no RSA or ECC.** It uses only SHA-256, HMAC-SHA256 and a secure
  random number generator. All three stay safe against quantum attacks at the strength
  we use them, so there is nothing in this repo to migrate.
- **Key exchange is already post-quantum** on almost every outbound connection. On
  Node 24 (OpenSSL 3.5), TLS 1.3 offers the hybrid `X25519MLKEM768` group by default,
  and every vendor we call except Etsy accepts it (see the probe below).
- **Signatures are the remaining exposure**, and vendors own them: Google's Firebase
  ID and App Check tokens, the certificates behind HTTPS, and workload identity
  federation (OIDC) tokens for deploys. We cannot change those algorithms ourselves.
  Our job is to pick up vendor changes when they ship.

## What we control: symmetric primitives only

| Primitive | Used for | Where |
|---|---|---|
| SHA-256 | Hash stored magic-link tokens | `libs/firebase/database/src/lib/{craft-club,music-together}-token.repository.ts` |
| SHA-256 | Gift-card print-link secrets, idempotency keys | `libs/firebase/maple-functions/gift-cards/src/lib/*` |
| SHA-256 | Throttle counter keys | `libs/firebase/functions/src/lib/throttle.utility.ts` |
| SHA-256 | Meta CAPI identifier hashing (Meta's required format) | `libs/firebase/meta-capi/src/lib/meta-capi.ts` |
| SHA-256 | Etsy OAuth PKCE challenge | `libs/firebase/etsy/src/lib/oauth/pkce.ts` |
| HMAC-SHA256 + `timingSafeEqual` | Webhook signature verification | `square-webhook.ts`, `tally-lead-webhook.ts` |
| `randomBytes` / `randomUUID` | Signing tokens, reservation codes, calendar feed tokens | `inline-agreements.utility.ts`, `create-registration.ts`, `family-calendar.utility.ts`, others |

Grover's algorithm, the main quantum attack on these, only halves their security. A
256-bit hash or HMAC key still gives about 128-bit security, which is the post-quantum
target. Random tokens are 192 to 256 bits.

**To keep it that way:** do not add RSA, ECDSA or Ed25519 keys of our own (for example
by signing JWTs ourselves) without revisiting this page. If we ever need to sign
something, prefer an HMAC with a Secret Manager key, or a vendor KMS key we can later
rotate to ML-DSA.

To re-run the inventory:

```bash
grep -rnE "createSign|createVerify|generateKeyPair|publicEncrypt|privateDecrypt|jsonwebtoken|from 'jose'|crypto\.subtle" \
  --include='*.ts' --include='*.tsx' libs apps tools | grep -v '\.spec\.'
```

An empty result means we still hold no asymmetric keys in code.

## Key exchange (TLS): already hybrid post-quantum

All six function codebases run on `nodejs24` (`firebase.json`). Node 24 ships OpenSSL
3.5, which offers `X25519MLKEM768` first in TLS 1.3. This blocks "harvest now,
decrypt later" against any connection where the server also supports it.

Probe from 2026-12-03: TLS 1.3 forced, only `X25519MLKEM768` offered, so the handshake
succeeds only if the server supports ML-KEM:

| Host | Hybrid ML-KEM |
|---|---|
| `connect.squareup.com` | yes |
| `api.webflow.com` | yes |
| `api.tally.so` | yes |
| `connect.mailerlite.com` | yes |
| `graph.facebook.com` (Meta CAPI) | yes |
| `www.google-analytics.com` (GA4) | yes |
| `firestore.googleapis.com`, `securetoken.googleapis.com` | yes |
| `us-east4-maple-and-spruce.cloudfunctions.net` (our functions) | yes |
| Public site (Webflow) and `vercel.com` (admin app host) | yes |
| `smtp.gmail.com:465` (send-email) | yes |
| `openapi.etsy.com` | **no**: TLS 1.2 only, classical X25519 |

Etsy is the one gap. The data sent there is product listings, not customer data, so
the exposure is low. Recheck when Etsy upgrades.

Browsers are the other half of each connection. Current Chrome, Edge, Firefox and
Safari all offer the hybrid group, so admin and widget traffic is covered too.

To re-run the probe:

```js
import tls from 'node:tls';
const ok = (host) => new Promise((res) => {
  const s = tls.connect({ host, port: 443, servername: host,
    ecdhCurve: 'X25519MLKEM768', minVersion: 'TLSv1.3' }, () => { s.end(); res(true); });
  s.on('error', () => res(false));
});
console.log(await ok('connect.squareup.com'));
```

### Decision: prefer post-quantum, do not require it

We considered forcing post-quantum key exchange (`ecdhCurve: 'X25519MLKEM768'`,
`minVersion: 'TLSv1.3'`) on outbound calls, and decided against it (2026-12-03):

- **It breaks Etsy today**, and would break any vendor that moves behind a CDN without
  ML-KEM support. The failure would show up as an outage, not a warning.
- **It adds almost no protection.** The default already negotiates ML-KEM with every
  vendor that supports it. A real-time downgrade would mean forging the server's
  signature during the handshake, which the TLS 1.3 transcript signature prevents. The
  realistic threat is recorded traffic being decrypted later, and the default already
  covers it.

Inbound TLS (browsers to Cloud Functions, Firebase Hosting, Vercel, Webflow) ends on
Google's, Vercel's and Webflow's servers. We cannot configure it, and all of them
already offer hybrid ML-KEM to modern browsers.

### Old TLS versions on `cloudfunctions.net`

| Host | TLS 1.0 | TLS 1.1 | TLS 1.2+ |
|---|---|---|---|
| `us-east4-maple-and-spruce.cloudfunctions.net` | accepts | accepts | accepts |
| Public site (Webflow) | refuses | refuses | accepts |
| `maple-and-spruce.web.app` (Firebase Hosting) | refuses | refuses | accepts |

The default Cloud Functions domain still accepts TLS 1.0 and 1.1, and its TLS
settings cannot be changed. Turning those versions off would mean routing callables
through Firebase Hosting rewrites, which adds latency and a request timeout, or
putting a paid HTTPS load balancer with an SSL policy in front of them. **Accepted as
is:** modern browsers do not offer TLS 1.0 or 1.1, so no real client's connection
falls back to them. Revisit this if a compliance requirement (for example PCI scope)
ever covers these endpoints.

## Signatures: owned by vendors

If RSA or ECC breaks, the risk is forged identity, not leaked data. These are the
places that matter:

| Dependency | Algorithm today | What a break enables | Owner |
|---|---|---|---|
| Firebase Auth ID tokens, checked by `verifyIdToken` in `functions.utility.ts` | RS256 | Forged sign-in as any user, including an admin | Google |
| App Check tokens | RS256 | Bypass the widget App Check gate (throttles still apply) | Google |
| HTTPS certificates (all hosts) | RSA / ECDSA | Impersonating a site, if the attacker can also intercept traffic | Certificate authorities, browsers |
| GitHub Actions to GCP deploys (workload identity federation) | RS256 OIDC | Forged deploy identity | GitHub, Google |
| Square payments, Apple Pay, card tokenization | Vendor-internal | Payment fraud | Square, Apple |
| Developer SSH and git signing keys | Ed25519 / RSA | Pushing as a maintainer | Us |

Our levers here are limited:

- **Keep `firebase-admin` current.** When Google adds a post-quantum signing algorithm
  for ID tokens, the change will arrive through the SDK and Google's published keys.
- **Keep the server-side role checks** (`requiringRole`, the callable-roles analyzer).
  A forged token still has to carry a role claim that `verifyIdToken` accepts. Custom
  claims are signed with the same key, so this is defense in depth, not a fix.
- **No long-lived service-account JSON keys.** Deploys already use workload identity
  federation, so there is no stored RSA private key to steal or forge against. Keep it
  that way.
- **SSH:** recent OpenSSH already uses a hybrid post-quantum key exchange. Generate
  new keys once OpenSSH ships post-quantum signature keys.

## If RSA or ECC is credibly broken

1. Confirm the break is real: a published paper, or a NIST or CISA advisory.
2. Rotate everything an attacker could replay or forge: Square, Webflow, Tally and
   MailerLite API tokens, webhook signature keys, and Secret Manager values. Sign
   everyone out by revoking Firebase refresh tokens.
3. Watch Google, Square, Vercel and Webflow advisories, and take SDK upgrades as soon
   as they land.
4. There is nothing to patch in our own code paths. Re-run the inventory grep above
   to confirm that is still true.

## Recheck triggers

- Adding any library or code that signs or encrypts with a public-key algorithm.
- Adding a new external vendor: run the TLS probe against its API host.
- Changing the functions runtime (`firebase.json` `runtime`).
- Yearly, or on the next credible cryptanalysis news.
