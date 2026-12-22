/**
 * newsletter: the website's email sign-up and its "Our latest news" list, as
 * one Cloud Function (ADR-029).
 *
 * **Why not routes on `publicSite`.** That router is reads only and holds no
 * secret, on purpose. Both routes here need the MailerLite key, so they get a
 * function of their own instead of handing the key to every public read.
 *
 * Replaces the Tally sign-up form (`0QPRq9`) on pages that use our own form.
 * Tally cannot take answers from another site's form.
 */
import { Functions, emailLinkThrottles } from '@maple/firebase/functions';
import type {
  GetRecentNewsRequest,
  GetRecentNewsResponse,
  JoinNewsletterRequest,
  JoinNewsletterResponse,
} from '@maple/ts/firebase/api-types';
import { defineString } from 'firebase-functions/params';
import { getRecentNews } from './get-recent-news';
import { joinNewsletter } from './join-newsletter';

// Declared as in `send-registration-conversion.ts`: duplicate declarations in
// one bundle are fine, mismatched defaults are not.
const metaPixelId = defineString('META_PIXEL_ID', {
  default: '1625932185289127',
});
const metaCapiBaseUrl = defineString('META_CAPI_BASE_URL', {
  default: 'https://graph.facebook.com',
});
const metaCapiApiVersion = defineString('META_CAPI_API_VERSION', {
  default: 'v20.0',
});

export const newsletter = Functions.router(
  'newsletter',
  {
    /**
     * Join the mailing list. App Check is only monitored: many visitors arrive
     * from ads inside Facebook's and Instagram's browsers, which often cannot
     * finish reCAPTCHA, and a refused sign-up is a lost one. The throttles and
     * the hidden field are what hold off abuse.
     */
    joinNewsletter: Functions.endpoint
      .withAppCheck('monitor')
      .throttling('joinNewsletter', emailLinkThrottles('email'))
      .usingSecrets('MAILERLITE_API_KEY', 'META_CAPI_TOKEN')
      .usingStrings('MAILERLITE_BASE_URL')
      .asRoute<JoinNewsletterRequest, JoinNewsletterResponse>(
        async (data, context, secrets, strings) =>
          joinNewsletter(
            data,
            { ip: context.ip, userAgent: context.userAgent },
            {
              mailerLite: {
                baseUrl: strings.MAILERLITE_BASE_URL,
                apiKey: secrets.MAILERLITE_API_KEY,
              },
              meta: {
                baseUrl: metaCapiBaseUrl.value(),
                apiVersion: metaCapiApiVersion.value(),
                pixelId: metaPixelId.value(),
                accessToken: secrets.META_CAPI_TOKEN,
              },
            },
          ),
      ),

    /** The last few newsletters that went to the whole list. */
    getRecentNews: Functions.endpoint
      .usingSecrets('MAILERLITE_API_KEY')
      .usingStrings('MAILERLITE_BASE_URL')
      .asRoute<GetRecentNewsRequest, GetRecentNewsResponse>(
        async (_data, _context, secrets, strings) => ({
          items: await getRecentNews({
            baseUrl: strings.MAILERLITE_BASE_URL,
            apiKey: secrets.MAILERLITE_API_KEY,
          }),
        }),
      ),
  },
  { concurrency: 80 },
);
