import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  buildOrderBody,
  buildProductBody,
  createOrUpdateOrder,
  findUnmailableEmails,
  listNewsletters,
  MailerLiteError,
  subscribe,
  tryRecordOrder,
  type MailerLiteConfig,
  type MailerLiteOrder,
  type MailerLiteProduct,
} from './mailerlite';

const config: MailerLiteConfig = {
  baseUrl: 'https://ml.test',
  apiKey: 'test-key',
  shopId: '42',
};

const product: MailerLiteProduct = {
  resourceId: 'class-1',
  name: 'Intro to Pottery',
  price: 47.7,
  url: 'https://example.com/classes/pottery',
};

const order: MailerLiteOrder = {
  resourceId: 'MS-ABC123',
  customerEmail: '  Robin@Example.COM ',
  items: [{ productResourceId: 'class-1', quantity: 2, price: 47.7 }],
  totalPrice: 95.4,
  status: 'complete',
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const silent = { log: vi.fn(), error: vi.fn() };

describe('buildOrderBody', () => {
  it('never subscribes the buyer and leaves accepts_marketing untouched', () => {
    const body = buildOrderBody(order) as {
      customer: Record<string, unknown>;
    };
    expect(body.customer).toEqual({
      resource_id: 'robin@example.com',
      email: 'robin@example.com',
      create_subscriber: false,
    });
    expect(body.customer).not.toHaveProperty('accepts_marketing');
  });

  it('keys the order and cart on our id, with one cart line per item', () => {
    expect(buildOrderBody(order)).toMatchObject({
      resource_id: 'MS-ABC123',
      cart: {
        resource_id: 'MS-ABC123',
        items: [
          {
            resource_id: 'MS-ABC123-1',
            product_resource_id: 'class-1',
            quantity: 2,
            price: 47.7,
          },
        ],
      },
      status: 'complete',
      total_price: 95.4,
    });
  });
});

describe('buildProductBody', () => {
  it('excludes classes from product automations', () => {
    expect(buildProductBody(product)).toEqual({
      resource_id: 'class-1',
      name: 'Intro to Pottery',
      price: 47.7,
      url: 'https://example.com/classes/pottery',
      exclude_from_automations: true,
    });
  });

  it('omits url when there is none', () => {
    expect(buildProductBody({ ...product, url: undefined })).not.toHaveProperty(
      'url',
    );
  });
});

describe('requests', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('upserts the product, then creates the order, with resource ids and the key', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(201, { data: {} }))
      .mockResolvedValueOnce(jsonResponse(201, { data: {} }));

    await expect(
      tryRecordOrder(config, [product], order, silent),
    ).resolves.toBe(true);

    const [productCall, orderCall] = fetchMock.mock.calls;
    expect(productCall[0]).toBe(
      'https://ml.test/api/ecommerce/shops/42/products?with_resource_id',
    );
    expect(orderCall[0]).toBe(
      'https://ml.test/api/ecommerce/shops/42/orders?with_resource_id',
    );
    expect(orderCall[1].method).toBe('POST');
    expect(orderCall[1].headers.Authorization).toBe('Bearer test-key');
    expect(orderCall[1].signal).toBeInstanceOf(AbortSignal);
  });

  it('updates the existing order when MailerLite says it already exists', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(422, {
          message:
            "An Ecommerce order with this resource ID already exists. Please include 'with_resource_id' in your request to update it.",
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { data: {} }));

    await expect(createOrUpdateOrder(config, order)).resolves.toBe('updated');

    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe(
      'https://ml.test/api/ecommerce/shops/42/orders/MS-ABC123?with_resource_id',
    );
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body)).toEqual({
      status: 'complete',
      total_price: 95.4,
    });
  });

  it('rethrows any other 422 rather than overwriting', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(422, { message: 'The cart.items field is required.' }),
    );
    await expect(createOrUpdateOrder(config, order)).rejects.toBeInstanceOf(
      MailerLiteError,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('swallows a failure and reports it without throwing', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { message: 'down' }));
    const logger = { log: vi.fn(), error: vi.fn() };

    await expect(
      tryRecordOrder(config, [product], order, logger),
    ).resolves.toBe(false);
    // The product failed, so no order was attempted.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      'MailerLite order send failed',
      expect.objectContaining({ orderResourceId: 'MS-ABC123' }),
    );
  });

  it('swallows a network error or timeout', async () => {
    fetchMock.mockRejectedValueOnce(
      new DOMException('timed out', 'TimeoutError'),
    );
    await expect(
      tryRecordOrder(config, [product], order, silent),
    ).resolves.toBe(false);
  });
});

describe('findUnmailableEmails', () => {
  const connection = { baseUrl: 'https://ml.test', apiKey: 'test-key' };
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reads every page and ignores anyone still active', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(200, {
          data: [
            { email: 'Robin@Example.com', status: 'unsubscribed' },
            { email: 'olive@example.com', status: 'active' },
          ],
          meta: { next_cursor: 'abc' },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(200, {
          data: [{ email: 'sam@example.com', status: 'junk' }],
          meta: { next_cursor: null },
        }),
      );
    expect(await findUnmailableEmails(connection)).toEqual(
      new Set(['robin@example.com', 'sam@example.com']),
    );
    const first = new URL(fetchMock.mock.calls[0][0]);
    expect(first.pathname).toBe('/api/subscribers');
    expect(first.searchParams.get('filter[status]')).toBe('unsubscribed,junk,bounced');
    expect(new URL(fetchMock.mock.calls[1][0]).searchParams.get('cursor')).toBe('abc');
  });

  it('throws rather than answer with a partial list', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { message: 'no' }));
    await expect(findUnmailableEmails(connection)).rejects.toThrow(MailerLiteError);
    fetchMock.mockResolvedValueOnce(jsonResponse(200, {}));
    await expect(findUnmailableEmails(connection)).rejects.toThrow('unexpected');
    fetchMock.mockImplementation(async () =>
      jsonResponse(200, { data: [], meta: { next_cursor: 'again' } }),
    );
    await expect(findUnmailableEmails(connection)).rejects.toThrow('too many');
  });
});

describe('subscribe', () => {
  const connection = { baseUrl: 'https://ml.test', apiKey: 'test-key' };
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('adds the address, and brings back someone who had unsubscribed', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { data: {} }));
    await subscribe(connection, { email: ' Robin@Example.com', ip: '203.0.113.7' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://ml.test/api/subscribers');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({
      email: 'robin@example.com',
      resubscribe: true,
      ip_address: '203.0.113.7',
    });
  });

  it('adds to a group, and can leave an earlier unsubscribe alone', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { data: {} }));
    await subscribe(connection, {
      email: 'robin@example.com',
      groupId: '42',
      resubscribe: false,
    });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      email: 'robin@example.com',
      resubscribe: false,
      groups: ['42'],
    });
  });

  it('throws with the status when MailerLite refuses', async () => {
    fetchMock.mockResolvedValue(jsonResponse(422, { message: 'no' }));
    await expect(
      subscribe(connection, { email: 'robin@example.com' }),
    ).rejects.toMatchObject({ status: 422 });
  });
});

describe('listNewsletters', () => {
  const connection = { baseUrl: 'https://ml.test', apiKey: 'test-key' };
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  // Shaped like the live API's answer, captured 2026-12-22.
  const campaign = (over: Record<string, unknown> = {}, email = {}) => ({
    status: 'sent',
    type: 'regular',
    filter: [],
    started_at: '2026-12-15 16:00:53',
    emails: [
      {
        subject: 'Winter classes',
        preview_url: 'https://preview.mailerlite.io/preview/1/emails/2',
        ...email,
      },
    ],
    ...over,
  });

  it('asks for sent campaigns and returns them newest first', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        data: [
          campaign({ started_at: '2026-11-04 17:30:16' }, { subject: 'Older' }),
          campaign(),
        ],
      }),
    );
    expect(await listNewsletters(connection)).toEqual([
      {
        title: 'Winter classes',
        url: 'https://preview.mailerlite.io/preview/1/emails/2',
        sentAt: '2026-12-15T16:00:53.000Z',
      },
      expect.objectContaining({ title: 'Older' }),
    ]);
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe('/api/campaigns');
    expect(url.searchParams.get('filter[status]')).toBe('sent');
  });

  it.each([
    ['one sent to a group', campaign({ filter: [[{ operator: 'in_any' }]] })],
    ['one whose recipients are unknown', campaign({ filter: undefined })],
    ['a draft', campaign({ status: 'draft' })],
    ['a subject with a merge tag', campaign({}, { subject: 'Hi {$name}' })],
    ['no subject', campaign({}, { subject: null })],
    ['no web version', campaign({}, { preview_url: null })],
    ['a link somewhere else', campaign({}, { preview_url: 'javascript:alert(1)' })],
    ['no send time', campaign({ started_at: null })],
  ])('leaves out %s', async (_label, only) => {
    fetchMock.mockResolvedValue(jsonResponse(200, { data: [only] }));
    expect(await listNewsletters(connection)).toEqual([]);
  });

  it('throws on an answer it does not understand', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { oops: true }));
    await expect(listNewsletters(connection)).rejects.toThrow('unexpected');
  });
});
