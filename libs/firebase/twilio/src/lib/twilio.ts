/**
 * Minimal Twilio client: send one text. Plain `fetch`, because the Twilio SDK
 * is large and every function in the bundle would load it on a cold start.
 *
 * Twilio itself handles STOP and START: once someone replies STOP it refuses
 * further texts to them with error 21610.
 *
 * @see https://www.twilio.com/docs/messaging/api/message-resource
 */

export interface TwilioConfig {
  /** `https://api.twilio.com` in prod; the mock server in tests. */
  baseUrl: string;
  accountSid: string;
  /** An API key and its secret, so one can be revoked on its own. */
  apiKeySid: string;
  apiKeySecret: string;
  /** The service our approved number belongs to. */
  messagingServiceSid: string;
}

/** `fetch` has no default timeout. */
const TIMEOUT_MS = 8_000;

/** 21610: replied STOP. 21211, 21614: not a number that can get texts. */
const PERMANENT_CODES = [21610, 21211, 21614];

/**
 * Twilio answered and did not take the text. The message leaves out Twilio's
 * own wording, which repeats the customer's number.
 */
export class TwilioError extends Error {
  constructor(
    readonly status: number,
    readonly code: number | undefined
  ) {
    super(`Twilio ${status} (code ${code ?? 'none'})`);
    this.name = 'TwilioError';
  }

  /** Trying again would never work for this person. */
  get isPermanent(): boolean {
    return this.code !== undefined && PERMANENT_CODES.includes(this.code);
  }
}

/** Resolves once Twilio has accepted the text for delivery. */
export async function sendText(
  config: TwilioConfig,
  text: {
    to: string;
    body: string;
    /** Give up if it cannot be delivered within this long (max 10 hours). */
    validForSeconds: number;
  }
): Promise<void> {
  const auth = Buffer.from(
    `${config.apiKeySid}:${config.apiKeySecret}`
  ).toString('base64');
  const response = await fetch(
    `${config.baseUrl}/2010-04-01/Accounts/${encodeURIComponent(config.accountSid)}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        To: text.to,
        MessagingServiceSid: config.messagingServiceSid,
        Body: text.body,
        ValidityPeriod: String(text.validForSeconds),
      }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }
  );
  if (response.ok) return;
  const answer = (await response.json().catch(() => ({}))) as { code?: number };
  throw new TwilioError(response.status, answer.code);
}
