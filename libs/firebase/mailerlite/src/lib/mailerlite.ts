/**
 * Minimal MailerLite client: e-commerce orders, who has unsubscribed
 * (`findUnmailableEmails`), the website's sign-up (`subscribe`) and its news
 * list (`listNewsletters`), at the end.
 *
 * Sends orders to a MailerLite "custom" shop so campaign and automation reports
 * show the sales they earned. MailerLite credits an order to an email when the
 * buyer arrived through a tracked campaign link (its universal script on the
 * Webflow site records the click); the order itself only names the buyer's
 * email. See https://developers.mailerlite.com/guides/ecommerce.html.
 *
 * Every call uses `?with_resource_id`, so ids are ours: the class id for the
 * product, the confirmation number for the order. That makes a retry safe:
 *
 * - Creating a product whose resource id exists returns the existing product
 *   (it updates in place), so the product is upserted before every order.
 * - Creating an order whose resource id exists is REJECTED (422, "already
 *   exists"). We then update that order instead, so a retried trigger or a
 *   duplicate webhook never counts one sale twice.
 *
 * Consent: the customer is always sent with `create_subscriber: false`. An order
 * must never add a buyer to the mailing list; that needs their opt-in (#37/#38).
 * Verified against the live API on 2026-10-22: an order for an email that is not
 * a subscriber leaves it not a subscriber.
 */

/** Connection settings for one shop. */
export interface MailerLiteConfig {
  /** `https://connect.mailerlite.com` in prod; the mock server in tests. */
  baseUrl: string;
  apiKey: string;
  /** The MailerLite shop id (theirs, numeric string). */
  shopId: string;
  /** Abort each request after this many ms. `fetch` has no default timeout. */
  timeoutMs?: number;
}

/** @see MailerLiteConfig.timeoutMs */
export const DEFAULT_MAILERLITE_TIMEOUT_MS = 5_000;

/** A product, keyed by our own id. */
export interface MailerLiteProduct {
  resourceId: string;
  name: string;
  /** Unit price in dollars. */
  price: number;
  url?: string;
}

/** One line of an order. */
export interface MailerLiteOrderItem {
  productResourceId: string;
  quantity: number;
  /** Unit price in dollars. */
  price: number;
}

/** An order, keyed by our own id. */
export interface MailerLiteOrder {
  resourceId: string;
  customerEmail: string;
  items: MailerLiteOrderItem[];
  /** Order total in dollars. */
  totalPrice: number;
  status: 'pending' | 'complete';
}

/** Thrown for any non-2xx answer, carrying the status for the caller. */
export class MailerLiteError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`MailerLite ${status}: ${body}`);
    this.name = 'MailerLiteError';
  }
}

async function request(
  config: MailerLiteConfig,
  method: 'POST' | 'PUT',
  path: string,
  body: unknown,
): Promise<unknown> {
  const url = `${config.baseUrl}/api/ecommerce/shops/${encodeURIComponent(
    config.shopId,
  )}${path}?with_resource_id`;
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(
      config.timeoutMs ?? DEFAULT_MAILERLITE_TIMEOUT_MS,
    ),
  });
  const text = await response.text().catch(() => '');
  if (!response.ok) throw new MailerLiteError(response.status, text);
  return text ? JSON.parse(text) : undefined;
}

/** The product body MailerLite expects. */
export function buildProductBody(
  product: MailerLiteProduct,
): Record<string, unknown> {
  return {
    resource_id: product.resourceId,
    name: product.name,
    price: product.price,
    ...(product.url ? { url: product.url } : {}),
    // A class is bought once for a date; MailerLite's product-based
    // automations (abandoned cart, "bought X") don't apply to it.
    exclude_from_automations: true,
  };
}

/** The order body MailerLite expects. */
export function buildOrderBody(
  order: MailerLiteOrder,
): Record<string, unknown> {
  const email = order.customerEmail.trim().toLowerCase();
  return {
    resource_id: order.resourceId,
    customer: {
      // The email is the stable person key, as on Meta (`external_id`).
      resource_id: email,
      email,
      // Never subscribe a buyer from an order. `accepts_marketing` is left out
      // on purpose so an existing subscriber's status is not touched.
      create_subscriber: false,
    },
    cart: {
      resource_id: order.resourceId,
      items: order.items.map((item, index) => ({
        resource_id: `${order.resourceId}-${index + 1}`,
        product_resource_id: item.productResourceId,
        quantity: item.quantity,
        price: item.price,
      })),
    },
    status: order.status,
    total_price: order.totalPrice,
  };
}

/** Create the product, or update it when the id already exists. */
export async function upsertProduct(
  config: MailerLiteConfig,
  product: MailerLiteProduct,
): Promise<void> {
  await request(config, 'POST', '/products', buildProductBody(product));
}

function isAlreadyExists(err: unknown): boolean {
  return (
    err instanceof MailerLiteError &&
    err.status === 422 &&
    /already exists/i.test(err.body)
  );
}

/**
 * Create the order. If one with this resource id already exists (a retry),
 * update its status and total instead. Returns which happened.
 */
export async function createOrUpdateOrder(
  config: MailerLiteConfig,
  order: MailerLiteOrder,
): Promise<'created' | 'updated'> {
  try {
    await request(config, 'POST', '/orders', buildOrderBody(order));
    return 'created';
  } catch (err) {
    if (!isAlreadyExists(err)) throw err;
    await request(
      config,
      'PUT',
      `/orders/${encodeURIComponent(order.resourceId)}`,
      { status: order.status, total_price: order.totalPrice },
    );
    return 'updated';
  }
}

/**
 * Upsert each product, then send the order. Best-effort: logs and swallows
 * every error, like `trySendMetaCapiEvents`, because a missed revenue report
 * must never retry-loop a trigger or touch the registration.
 * Returns whether the order reached MailerLite.
 */
export async function tryRecordOrder(
  config: MailerLiteConfig,
  products: MailerLiteProduct[],
  order: MailerLiteOrder,
  logger: Pick<Console, 'log' | 'error'> = console,
): Promise<boolean> {
  try {
    for (const product of products) await upsertProduct(config, product);
    const outcome = await createOrUpdateOrder(config, order);
    logger.log(`MailerLite order ${outcome}`, {
      orderResourceId: order.resourceId,
      totalPrice: order.totalPrice,
    });
    return true;
  } catch (err) {
    logger.error('MailerLite order send failed', {
      orderResourceId: order.resourceId,
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

/** What reading subscribers needs: no shop. */
export type MailerLiteConnection = Omit<MailerLiteConfig, 'shopId'>;

/** Statuses that mean "do not send this person marketing". */
const UNMAILABLE_STATUSES = ['unsubscribed', 'junk', 'bounced'];

/** Pages of 1000. Far past this list; stops a cursor that never ends. */
const MAX_SUBSCRIBER_PAGES = 20;

/**
 * Every address that unsubscribed, reported us as spam, or bounced, in lower
 * case. Throws when MailerLite cannot say, including when there is more than
 * was read: a caller about to send must not take a partial list for a whole one.
 *
 * @see https://developers.mailerlite.com/api/subscribers#list-all-subscribers
 */
export async function findUnmailableEmails(
  config: MailerLiteConnection,
): Promise<Set<string>> {
  const found = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < MAX_SUBSCRIBER_PAGES; page++) {
    const query = new URLSearchParams({
      'filter[status]': UNMAILABLE_STATUSES.join(','),
      limit: '1000',
      ...(cursor ? { cursor } : {}),
    });
    const response = await fetch(`${config.baseUrl}/api/subscribers?${query}`, {
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(
        config.timeoutMs ?? DEFAULT_MAILERLITE_TIMEOUT_MS,
      ),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new MailerLiteError(response.status, body);
    }
    const result = (await response.json()) as {
      data?: Array<{ email: string; status: string }>;
      meta?: { next_cursor?: string | null };
    };
    if (!Array.isArray(result.data)) {
      throw new Error('MailerLite: unexpected subscribers response');
    }
    for (const subscriber of result.data) {
      // Checked here too, so an ignored filter cannot suppress everyone.
      if (UNMAILABLE_STATUSES.includes(subscriber.status)) {
        found.add(subscriber.email.trim().toLowerCase());
      }
    }
    cursor = result.meta?.next_cursor ?? undefined;
    if (!cursor) return found;
  }
  throw new Error('MailerLite: too many subscriber pages');
}

async function api(
  config: MailerLiteConnection,
  path: string,
  init: { method: 'GET' } | { method: 'POST'; body: unknown },
): Promise<unknown> {
  const response = await fetch(`${config.baseUrl}/api${path}`, {
    method: init.method,
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      Accept: 'application/json',
      ...(init.method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(init.method === 'POST' ? { body: JSON.stringify(init.body) } : {}),
    signal: AbortSignal.timeout(
      config.timeoutMs ?? DEFAULT_MAILERLITE_TIMEOUT_MS,
    ),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new MailerLiteError(response.status, body);
  }
  return response.json();
}

/**
 * Put someone on the mailing list because they asked to be on it. Only ever
 * call this for a person's own sign-up; a purchase is not one.
 *
 * Safe to repeat: an existing subscriber is left as they are, and `groupId`
 * adds them to that group without removing them from others. `resubscribe`
 * (the default) brings back someone who had unsubscribed: a person who fills
 * in the newsletter form again means it. Pass `false` to respect the earlier
 * unsubscribe; MailerLite then refuses them with a 422.
 *
 * @see https://developers.mailerlite.com/api/subscribers#createupsert-subscriber
 */
export async function subscribe(
  config: MailerLiteConnection,
  person: {
    email: string;
    ip?: string;
    groupId?: string;
    resubscribe?: boolean;
  },
): Promise<void> {
  await api(config, '/subscribers', {
    method: 'POST',
    body: {
      email: person.email.trim().toLowerCase(),
      resubscribe: person.resubscribe ?? true,
      ...(person.groupId ? { groups: [person.groupId] } : {}),
      ...(person.ip ? { ip_address: person.ip } : {}),
    },
  });
}

/** A newsletter's subject, public web version and send time. */
export interface MailerLiteNewsletter {
  title: string;
  url: string;
  sentAt: string;
}

/** Where MailerLite serves the public web version of an email. */
const PREVIEW_ORIGIN = 'https://preview.mailerlite.io/';

/** Far more than the site shows, since some are filtered out below. */
const NEWSLETTERS_READ = 25;

/**
 * Newsletters that went to EVERY subscriber, newest first.
 *
 * One sent to a group or segment (class attendees, say) was not written for
 * the public, so only campaigns with an empty recipient filter count. Subjects
 * that use a merge tag (`{$name}`) are left out: they only read right in the
 * email.
 *
 * @see https://developers.mailerlite.com/api/campaigns#campaign-list
 */
export async function listNewsletters(
  config: MailerLiteConnection,
): Promise<MailerLiteNewsletter[]> {
  const query = new URLSearchParams({
    'filter[status]': 'sent',
    'filter[type]': 'regular',
    limit: String(NEWSLETTERS_READ),
  });
  const result = (await api(config, `/campaigns?${query}`, {
    method: 'GET',
  })) as {
    data?: Array<{
      status?: string;
      filter?: unknown;
      started_at?: string | null;
      emails?: Array<{ subject?: string | null; preview_url?: string | null }>;
    }>;
  };
  if (!Array.isArray(result.data)) {
    throw new Error('MailerLite: unexpected campaigns response');
  }
  return result.data
    .flatMap((campaign) => {
      const toEveryone =
        Array.isArray(campaign.filter) && campaign.filter.length === 0;
      const email = campaign.emails?.[0];
      const title = email?.subject?.trim();
      const url = email?.preview_url;
      // "2026-12-15 16:00:53", in UTC.
      const sent = new Date(`${campaign.started_at?.replace(' ', 'T')}Z`);
      if (
        campaign.status !== 'sent' ||
        !toEveryone ||
        !title ||
        title.includes('{$') ||
        !url?.startsWith(PREVIEW_ORIGIN) ||
        Number.isNaN(sent.getTime())
      ) {
        return [];
      }
      return [{ title, url, sentAt: sent.toISOString() }];
    })
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt));
}
