/** `newsletter/joinNewsletter`: put one visitor on the mailing list. */
import { randomUUID } from 'node:crypto';
import { throwValidationError } from '@maple/firebase/functions';
import {
  MailerLiteError,
  subscribe,
  type MailerLiteConnection,
} from '@maple/firebase/mailerlite';
import {
  trySendMetaCapiEvents,
  type MetaCapiConfig,
} from '@maple/firebase/meta-capi';
import { HttpsError } from 'firebase-functions/v2/https';
import { newsletterSignupValidation } from '@maple/ts/validation';
import type {
  JoinNewsletterRequest,
  JoinNewsletterResponse,
} from '@maple/ts/firebase/api-types';

export interface JoinNewsletterServices {
  mailerLite: MailerLiteConnection;
  meta: MetaCapiConfig;
}

/** The visitor is waiting on this, and it must not cost them the sign-up. */
const META_TIMEOUT_MS = 2_000;

export async function joinNewsletter(
  data: JoinNewsletterRequest,
  visitor: { ip?: string; userAgent?: string },
  services: JoinNewsletterServices,
): Promise<JoinNewsletterResponse> {
  const eventId = `newsletter-${randomUUID()}`;
  // A bot filled in the hidden field. Answer as usual so it learns nothing.
  if (data?.website) return { ok: true, eventId };

  const result = newsletterSignupValidation({ email: data?.email });
  if (result.hasErrors()) throwValidationError(result.getErrors());
  const email = data.email.trim().toLowerCase();

  try {
    await subscribe(services.mailerLite, { email, ip: visitor.ip });
  } catch (err) {
    // MailerLite's own check on the address is stricter than ours.
    if (err instanceof MailerLiteError && err.status === 422) {
      throwValidationError({ email: ['Email must be a valid email address'] });
    }
    // Never the address: only what MailerLite answered.
    console.error('[newsletter] MailerLite sign-up failed', {
      status: err instanceof MailerLiteError ? err.status : undefined,
      error: err instanceof MailerLiteError ? undefined : String(err),
    });
    // 503, not a 4xx: the page offers the Tally form instead on this one.
    throw new HttpsError(
      'unavailable',
      'We could not add you just now. Please try again in a minute.',
    );
  }

  // Same event the Tally sign-up sends (`tally-lead-webhook.ts`), so the ad
  // account keeps counting the same thing.
  const { source, medium, campaign, content, term } = data.utm ?? {};
  await trySendMetaCapiEvents(
    { ...services.meta, timeoutMs: META_TIMEOUT_MS },
    [
      {
        eventName: 'Lead',
        eventId,
        actionSource: 'website',
        eventSourceUrl: data.metaAttribution?.eventSourceUrl,
        user: {
          email,
          country: 'us',
          externalId: email,
          fbp: data.metaAttribution?.fbp,
          fbc: data.metaAttribution?.fbc,
          ip: visitor.ip,
          userAgent: visitor.userAgent,
        },
        customData: {
          content_name: 'email-signup',
          content_category: 'newsletter',
          ...(source && { utm_source: source }),
          ...(medium && { utm_medium: medium }),
          ...(campaign && { utm_campaign: campaign }),
          ...(content && { utm_content: content }),
          ...(term && { utm_term: term }),
        },
      },
    ],
  );
  return { ok: true, eventId };
}
