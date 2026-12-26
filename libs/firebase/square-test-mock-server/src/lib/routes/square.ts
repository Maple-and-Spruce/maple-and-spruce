/**
 * Square API mock routes.
 *
 * Implements the Square API endpoints used by our functions:
 * - POST /v2/orders (create order)
 * - POST /v2/payments (create payment)
 * - GET /v2/payments/:paymentId (get payment)
 * - POST /v2/refunds (refund payment)
 * - POST /v2/catalog/batch-upsert (create/update catalog items)
 * - GET /v2/catalog/object/:objectId (get catalog item, as last upserted)
 * - GET /v2/catalog/list (every stored object of the requested types)
 * - DELETE /v2/catalog/object/:objectId (delete catalog item)
 * - POST /v2/catalog/images (upload catalog image)
 * - POST /v2/inventory/changes/batch-create (set/adjust inventory)
 */
import { SquareMockServer } from '../square-mock-server';

let orderCounter = 0;
let paymentCounter = 0;
let refundCounter = 0;
let catalogCounter = 0;
let imageCounter = 0;
let inventoryChangeCounter = 0;
let customerCounter = 0;
let cardCounter = 0;
let subscriptionCounter = 0;
let paymentLinkCounter = 0;

/**
 * Catalog objects upserted through `batch-upsert`, keyed by server id, in
 * Square WIRE shape (snake_case).
 *
 * Kept so the catalog behaves like Square's: a GET serves back what was
 * written, every write bumps the version, and a write carrying a version
 * other than the current one is refused with VERSION_MISMATCH. Square also
 * moves an item's version without us writing to it (a Dashboard edit, and on
 * dev a freshly created product by its first edit), which
 * `POST /_mock/catalog/:objectId/touch` reproduces. Before this the mock
 * answered every write with `version: 1` and every GET with a canned item, so
 * a stale cached version could never surface in a suite.
 */
const catalogObjects = new Map<string, Record<string, unknown>>();
/** Square versions only go up. One value per batch-upsert, as in Square. */
let catalogVersionClock = 0;

/**
 * Refunds already made, by the idempotency key that made them, with the request
 * each key was first used for. As with payments, Square answers a repeated key
 * with the first refund, and refuses it for a different request.
 */
const refundsByIdempotencyKey = new Map<
  string,
  { request: string; response: Record<string, unknown> }
>();
/** Payment ids whose refunds fail until cleared, set by a test. */
const failingRefunds = new Set<string>();

/**
 * Refund rules every kind of payment shares. Returns the answer when there is
 * one already (a failure a test asked for, or a repeated key), else undefined.
 */
export function refundAnswer(
  body: Record<string, unknown>
): { status: number; body: Record<string, unknown> } | undefined {
  const paymentId = (body['payment_id'] ?? body['paymentId']) as string;
  const refused = (code: string, detail: string) => ({
    status: 400,
    body: { errors: [{ category: 'REFUND_ERROR', code, detail }] },
  });
  if (failingRefunds.has(paymentId)) {
    return refused('REFUND_DECLINED', 'The refund was declined.');
  }
  const key = (body['idempotency_key'] ?? body['idempotencyKey']) as string;
  // The same limit payments have; the key is required.
  if (!key || key.length > 45) {
    return refused('VALUE_TOO_LONG', 'Field must not be greater than 45 length');
  }
  const made = refundsByIdempotencyKey.get(key);
  if (!made) return undefined;
  return made.request === JSON.stringify(body)
    ? { status: 200, body: made.response }
    : refused('IDEMPOTENCY_KEY_REUSED', 'Different request parameters used for the same idempotency_key');
}

/** Remember a refund under its key. */
export function rememberRefund(
  body: Record<string, unknown>,
  response: Record<string, unknown>
): void {
  const key = (body['idempotency_key'] ?? body['idempotencyKey']) as string;
  refundsByIdempotencyKey.set(key, { request: JSON.stringify(body), response });
}

/** In-memory store of created payments for get/refund lookups */
const payments = new Map<string, Record<string, unknown>>();
/**
 * Payments already taken, keyed by the idempotency key that took them.
 *
 * Real Square returns the ORIGINAL payment when a key is reused rather than
 * taking a second one, and that behaviour is the whole reason the lesson
 * billing path derives a stable key from the charge id (#81, legacy #864). A mock
 * that quietly minted a fresh payment per call would agree with whatever the
 * code assumed and prove nothing.
 */
const paymentsByIdempotencyKey = new Map<string, Record<string, unknown>>();
/**
 * What each key was first used for. Square answers a *changed* request under a
 * used key with an error, not a payment. Without this the suite passed while
 * "Try again" sent a family's new card under the declined card's key.
 * @see https://developer.squareup.com/docs/build-basics/common-api-patterns/idempotency
 */
const requestsByIdempotencyKey = new Map<string, string>();
/**
 * When set, the next `POST /v2/payments` fails with this error instead of
 * succeeding — the declined card a test cannot otherwise produce.
 */
let declineNextPayment: string | null = null;
/**
 * Orders created by the hosted-checkout Payment Link route, keyed by order id.
 * Stored in Square WIRE shape (snake_case) so `GET /v2/orders/:id` can serve
 * back the `reference_id` the webhook reconciliation reads.
 */
const createdOrders = new Map<string, Record<string, unknown>>();
/** Craft Club: subscriptions are stored so cancel can look them up. */
const subscriptions = new Map<string, Record<string, unknown>>();

/**
 * POS integration-test fixtures. Seeded via `POST /_mock/pos-fixture` so a
 * test can stand up a deterministic payment → order → customer graph that the
 * `processPosSale` worker fetches. Objects are stored in Square WIRE shape
 * (snake_case) — the SDK's serde converts them to camelCase for our services.
 * Reset by `resetSquareState()`.
 */
const posFixturePayments = new Map<string, Record<string, unknown>>();
const posFixtureOrders = new Map<string, Record<string, unknown>>();
const posFixtureCustomers = new Map<string, Record<string, unknown>>();

/**
 * Cards on file, in Square WIRE shape, served by `GET /v2/cards`.
 *
 * Seeded via `POST /_mock/cards` so a test can stand up the state Katie
 * actually produces — a card saved in the Square app, in person — without
 * going through `POST /v2/cards`, which (correctly) demands an SCA
 * verification token the POS flow never gives us.
 */
const cardsOnFile = new Map<string, Record<string, unknown>>();

export function registerSquareRoutes(server: SquareMockServer): void {
  // Create order (required before payment in registration flow)
  server.post('/v2/orders', (req) => {
    const body = req.body as Record<string, unknown>;
    orderCounter++;
    const orderId = `mock-order-${orderCounter}`;

    return {
      status: 200,
      body: {
        order: {
          id: orderId,
          location_id: (body['order'] as Record<string, unknown>)?.['location_id'] ?? 'mock-location',
          state: 'OPEN',
          total_money: { amount: 0, currency: 'USD' },
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      },
    };
  });

  // Create payment
  server.post('/v2/payments', (req) => {
    const body = req.body as Record<string, unknown>;

    const idempotencyKey = (body['idempotency_key'] ??
      body['idempotencyKey']) as string | undefined;

    // Real Square caps the key at 45 characters and rejects the request
    // outright. The mock used to accept any length, so the suite was green
    // while every lesson charge in production was refused (#99). A mock is
    // only worth having if it lies the way the real service does.
    if (idempotencyKey && idempotencyKey.length > 45) {
      return {
        status: 400,
        body: {
          errors: [
            {
              category: 'INVALID_REQUEST_ERROR',
              code: 'VALUE_TOO_LONG',
              detail: 'Field must not be greater than 45 length',
              field: 'idempotency_key',
            },
          ],
        },
      };
    }

    if (idempotencyKey) {
      const request = JSON.stringify([
        body['source_id'] ?? body['sourceId'],
        body['amount_money'] ?? body['amountMoney'],
      ]);
      const first = requestsByIdempotencyKey.get(idempotencyKey);
      if (first !== undefined && first !== request) {
        return {
          status: 400,
          body: {
            errors: [
              {
                category: 'INVALID_REQUEST_ERROR',
                code: 'IDEMPOTENCY_KEY_REUSED',
                detail: 'The idempotency key can only be retried with the same request data.',
                field: 'idempotency_key',
              },
            ],
          },
        };
      }
      requestsByIdempotencyKey.set(idempotencyKey, request);
    }

    // Real Square hands back the original payment for a reused key. Taking a
    // second one here would let a double-charge bug pass the suite.
    if (idempotencyKey) {
      const already = paymentsByIdempotencyKey.get(idempotencyKey);
      if (already) return { status: 200, body: { payment: already } };
    }

    if (declineNextPayment) {
      const code = declineNextPayment;
      declineNextPayment = null;
      return {
        status: 402,
        body: {
          errors: [
            {
              category: 'PAYMENT_METHOD_ERROR',
              code,
              detail: `Mock decline: ${code}`,
            },
          ],
        },
      };
    }

    paymentCounter++;
    const paymentId = `mock-payment-${paymentCounter}`;

    const payment = {
      id: paymentId,
      status: 'COMPLETED',
      amount_money: body['amount_money'] ?? body['amountMoney'],
      source_type: 'CARD',
      card_details: {
        status: 'CAPTURED',
        card: {
          card_brand: 'VISA',
          last_4: '1111',
        },
      },
      receipt_url: `https://squareupsandbox.com/receipt/mock/${paymentId}`,
      order_id: `mock-order-${paymentCounter}`,
      reference_id: body['reference_id'] ?? body['referenceId'],
      location_id: body['location_id'] ?? body['locationId'],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    payments.set(paymentId, payment);
    if (idempotencyKey) paymentsByIdempotencyKey.set(idempotencyKey, payment);

    return {
      status: 200,
      body: { payment },
    };
  });

  // Get payment. POS fixtures (seeded via /_mock/pos-fixture) take precedence
  // so an integration test can serve a deterministic COMPLETED payment with a
  // known order_id / customer_id / receipt_url.
  server.get('/v2/payments/:paymentId', (req) => {
    const seeded = posFixturePayments.get(req.params['paymentId']);
    if (seeded) {
      return { status: 200, body: { payment: seeded } };
    }
    const payment = payments.get(req.params['paymentId']);
    if (!payment) {
      return {
        status: 404,
        body: {
          errors: [
            {
              category: 'INVALID_REQUEST_ERROR',
              code: 'NOT_FOUND',
              detail: `Payment ${req.params['paymentId']} not found`,
            },
          ],
        },
      };
    }
    return { status: 200, body: { payment } };
  });

  // Get order. Served from POS fixtures — the `processPosSale` worker fetches
  // the order to read line items (catalog_object_id → class variation, money),
  // reference_id (web-order dedup), and customer_id (buyer).
  server.get('/v2/orders/:orderId', (req) => {
    const order =
      posFixtureOrders.get(req.params['orderId']) ??
      createdOrders.get(req.params['orderId']);
    if (!order) {
      return {
        status: 404,
        body: {
          errors: [
            {
              category: 'INVALID_REQUEST_ERROR',
              code: 'NOT_FOUND',
              detail: `Order ${req.params['orderId']} not found`,
            },
          ],
        },
      };
    }
    return { status: 200, body: { order } };
  });

  // Create hosted-checkout Payment Link (Safari/ITP fallback). Echoes the
  // order back with its `reference_id` (the Firestore registration id) and
  // stores it so `GET /v2/orders/:id` — used by the webhook reconciliation —
  // can resolve it. Total is computed from the request line items + taxes so
  // the amount lines up with what the card flow would have charged.
  server.post('/v2/online-checkout/payment-links', (req) => {
    const body = req.body as Record<string, unknown>;
    const order = (body['order'] as Record<string, unknown>) ?? {};
    paymentLinkCounter++;
    const orderId = `mock-order-link-${paymentLinkCounter}`;
    const paymentLinkId = `mock-plink-${paymentLinkCounter}`;

    const lineItems = (order['line_items'] as Record<string, unknown>[]) ?? [];
    const subtotal = lineItems.reduce((sum, li) => {
      const qty = Number(li['quantity'] ?? 1);
      const base =
        (li['base_price_money'] as Record<string, unknown>)?.['amount'] ?? 0;
      return sum + Number(base) * qty;
    }, 0);
    const taxes = (order['taxes'] as Record<string, unknown>[]) ?? [];
    const taxTotal = taxes.reduce((sum, t) => {
      const pct = Number(t['percentage'] ?? 0);
      return sum + Math.round((subtotal * pct) / 100);
    }, 0);
    const total = subtotal + taxTotal;

    const storedOrder = {
      id: orderId,
      location_id: order['location_id'] ?? 'mock-location',
      reference_id: order['reference_id'],
      state: 'OPEN',
      line_items: lineItems,
      total_money: { amount: total, currency: 'USD' },
      total_tax_money: { amount: taxTotal, currency: 'USD' },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    createdOrders.set(orderId, storedOrder);

    return {
      status: 200,
      body: {
        payment_link: {
          id: paymentLinkId,
          version: 1,
          order_id: orderId,
          url: `https://square.link/u/${paymentLinkId}`,
          long_url: `https://checkout.square.site/merchant/mock/checkout/${paymentLinkId}`,
          created_at: new Date().toISOString(),
        },
        related_resources: { orders: [storedOrder] },
      },
    };
  });

  // Get customer. Served from POS fixtures. Returns 200 with an empty body
  // when not seeded so the Square SDK doesn't throw on a non-2xx status —
  // `CustomersService.get` sees no `customer` and resolves to null (the
  // no-email path), matching a POS sale rung up with no customer attached.
  server.get('/v2/customers/:customerId', (req) => {
    const customer = posFixtureCustomers.get(req.params['customerId']);
    if (!customer) {
      return { status: 200, body: {} };
    }
    return { status: 200, body: { customer } };
  });

  // Refund payment
  server.post('/v2/refunds', (req) => {
    const body = req.body as Record<string, unknown>;
    const answered = refundAnswer(body);
    if (answered) return answered;
    refundCounter++;
    const refundId = `mock-refund-${refundCounter}`;
    const paymentId =
      (body['payment_id'] as string) ?? (body['paymentId'] as string);

    // Mark the payment as refunded
    const payment = payments.get(paymentId);
    if (payment) {
      payment['status'] = 'COMPLETED';
      payment['refunded_money'] =
        body['amount_money'] ?? body['amountMoney'];
    }

    const response = {
      refund: {
        id: refundId,
        status: 'COMPLETED',
        payment_id: paymentId,
        amount_money: body['amount_money'] ?? body['amountMoney'],
        reason: body['reason'] ?? 'Requested by seller',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    };
    rememberRefund(body, response);
    return { status: 200, body: response };
  });

  // Catalog batch upsert
  server.post('/v2/catalog/batch-upsert', (req) => {
    const body = req.body as Record<string, unknown>;
    const batches = (body['batches'] as Array<Record<string, unknown>>) ?? [];
    const mappings: Array<Record<string, string>> = [];
    const resolvedObjects: Array<Record<string, unknown>> = [];

    // Square refuses the whole batch if any object it already holds is sent
    // with a version other than its current one.
    for (const batch of batches) {
      const objects =
        (batch['objects'] as Array<Record<string, unknown>>) ?? [];
      for (const obj of objects) {
        const itemData = (obj['item_data'] ?? obj['itemData']) as
          | Record<string, unknown>
          | undefined;
        const nested =
          (itemData?.['variations'] as Array<Record<string, unknown>>) ?? [];
        for (const o of [obj, ...nested]) {
          const stored = catalogObjects.get(o['id'] as string);
          if (stored && Number(o['version']) !== Number(stored['version'])) {
            return {
              status: 400,
              body: {
                errors: [
                  {
                    category: 'INVALID_REQUEST_ERROR',
                    code: 'VERSION_MISMATCH',
                    detail: `Object version does not match for object: ${o['id']}`,
                  },
                ],
              },
            };
          }
        }
      }
    }
    catalogVersionClock++;
    const version = catalogVersionClock;

    // Build a map of client temp ID -> server ID so nested references resolve.
    // The SDK serializes to snake_case, so item_data and variations use
    // snake_case keys in the request body.
    const idMap = new Map<string, string>();

    for (const batch of batches) {
      const objects =
        (batch['objects'] as Array<Record<string, unknown>>) ?? [];
      for (const obj of objects) {
        catalogCounter++;
        const clientId = (obj['id'] as string) ?? `#temp-${catalogCounter}`;
        const serverId = clientId.startsWith('#')
          ? `mock-catalog-${catalogCounter}`
          : clientId;
        idMap.set(clientId, serverId);
        mappings.push({
          client_object_id: clientId,
          object_id: serverId,
        });

        // Also map nested variation IDs (inside item_data.variations)
        const itemData = (obj['item_data'] ?? obj['itemData']) as Record<string, unknown> | undefined;
        const variations = (itemData?.['variations'] as Array<Record<string, unknown>>) ?? [];
        for (const v of variations) {
          catalogCounter++;
          const vClientId = (v['id'] as string) ?? `#temp-var-${catalogCounter}`;
          const vServerId = vClientId.startsWith('#')
            ? `mock-catalog-${catalogCounter}`
            : vClientId;
          idMap.set(vClientId, vServerId);
          mappings.push({
            client_object_id: vClientId,
            object_id: vServerId,
          });
        }
      }
    }

    // Build resolved objects with server IDs, preserving nested structure.
    for (const batch of batches) {
      const objects =
        (batch['objects'] as Array<Record<string, unknown>>) ?? [];
      for (const obj of objects) {
        const clientId = (obj['id'] as string) ?? '';
        const serverId = idMap.get(clientId) ?? clientId;
        const resolved: Record<string, unknown> = {
          ...obj,
          id: serverId,
          version,
        };
        // Resolve nested variation IDs inside item_data (snake_case from SDK)
        const itemData = (obj['item_data'] ?? obj['itemData']) as Record<string, unknown> | undefined;
        if (itemData?.['variations']) {
          const variations = (
            itemData['variations'] as Array<Record<string, unknown>>
          ).map((v) => {
            const vClientId = (v['id'] as string) ?? '';
            return {
              ...v,
              id: idMap.get(vClientId) ?? vClientId,
              version,
            };
          });
          resolved['item_data'] = { ...itemData, variations };
          delete resolved['itemData'];
          // An item upsert replaces the item's variation list: a variation
          // left out is deleted, as in Square.
          const previous = catalogObjects.get(serverId);
          const previousVariations =
            ((previous?.['item_data'] as Record<string, unknown> | undefined)?.[
              'variations'
            ] as Array<Record<string, unknown>>) ?? [];
          for (const old of previousVariations) {
            if (!variations.some((v) => v['id'] === old['id'])) {
              catalogObjects.delete(old['id'] as string);
            }
          }
          for (const v of variations) {
            catalogObjects.set(v['id'] as string, v);
          }
        }
        catalogObjects.set(serverId, resolved);
        resolvedObjects.push(resolved);
      }
    }

    return {
      status: 200,
      body: {
        objects: resolvedObjects,
        id_mappings: mappings,
      },
    };
  });

  // List catalog objects. Serves what batch-upsert stored, filtered by the
  // comma-separated `types`, in one page (the mock never holds enough to
  // paginate). Items carry their variations nested, as Square's list does.
  server.get('/v2/catalog/list', (req) => {
    const types = (req.query['types'] ?? '')
      .split(',')
      .map((t) => t.trim().toUpperCase())
      .filter(Boolean);
    const objects = [...catalogObjects.values()].filter(
      (o) => types.length === 0 || types.includes(o['type'] as string),
    );
    return { status: 200, body: { objects } };
  });

  // Get catalog object. Anything written through batch-upsert is served back
  // as stored; an id the mock never saw gets the canned item older suites
  // rely on.
  server.get('/v2/catalog/object/:objectId', (req) => {
    const stored = catalogObjects.get(req.params['objectId']);
    if (stored) {
      return { status: 200, body: { object: stored, related_objects: [] } };
    }
    catalogCounter++;
    return {
      status: 200,
      body: {
        object: {
          type: 'ITEM',
          id: `mock-catalog-${catalogCounter}`,
          item_data: {
            name: 'Mock Catalog Item',
            variations: [],
          },
        },
      },
    };
  });

  // Delete catalog object
  server.delete('/v2/catalog/object/:objectId', (req) => {
    catalogObjects.delete(req.params['objectId']);
    return {
      status: 200,
      body: {
        deleted_object_ids: [req.params['objectId']],
        deleted_at: new Date().toISOString(),
      },
    };
  });

  // Upload catalog image
  // Square SDK sends multipart/form-data to POST /v2/catalog/images.
  // The mock ignores the multipart body and returns a canned image response.
  server.post('/v2/catalog/images', () => {
    imageCounter++;
    const imageId = `mock-image-${imageCounter}`;

    return {
      status: 200,
      body: {
        image: {
          type: 'IMAGE',
          id: imageId,
          image_data: {
            name: `mock-image-${imageCounter}.jpg`,
            url: `https://square-mock.example.com/images/${imageId}.jpg`,
          },
        },
      },
    };
  });

  // Batch create inventory changes
  // Square SDK sends POST to /v2/inventory/changes/batch-create
  server.post('/v2/inventory/changes/batch-create', (req) => {
    const body = req.body as Record<string, unknown>;
    const changes = (body['changes'] as Array<Record<string, unknown>>) ?? [];
    inventoryChangeCounter++;

    const counts = changes.map((change) => {
      const physicalCount = change['physical_count'] as Record<string, unknown> | undefined;
      const adjustment = change['adjustment'] as Record<string, unknown> | undefined;

      if (physicalCount) {
        return {
          catalog_object_id: physicalCount['catalog_object_id'],
          catalog_object_type: 'ITEM_VARIATION',
          location_id: physicalCount['location_id'],
          quantity: physicalCount['quantity'],
          state: physicalCount['state'] ?? 'IN_STOCK',
          calculated_at: new Date().toISOString(),
        };
      }

      if (adjustment) {
        return {
          catalog_object_id: adjustment['catalog_object_id'],
          catalog_object_type: 'ITEM_VARIATION',
          location_id: adjustment['location_id'],
          quantity: adjustment['quantity'],
          state: adjustment['to_state'] ?? 'IN_STOCK',
          calculated_at: new Date().toISOString(),
        };
      }

      return {};
    });

    return {
      status: 200,
      body: { counts },
    };
  });

  registerCraftClubRoutes(server);
  registerMockControlRoutes(server);
}

/**
 * Test-control endpoints under /_mock/*.
 *
 * The mock server runs in its own process, separate from the test runner, so
 * suites need an HTTP surface to reset state and read back the requests the
 * function process sent. Mirrors the Etsy mock's `/_mock/*` pattern. These
 * routes are prefixed with `_mock/` to stay obviously non-Square.
 */
function registerMockControlRoutes(server: SquareMockServer): void {
  // Clear recorded requests + reset in-memory catalog/inventory/payment state.
  server.post('/_mock/reset', () => {
    server.clearRequests();
    resetSquareState();
    return { status: 200, body: { ok: true } };
  });

  // Return the recorded requests as JSON so tests can assert on the actual
  // payloads the function sent to Square. Query filtering is done client-side
  // by the test (the handler has no access to the query string).
  server.get('/_mock/requests', () => {
    return { status: 200, body: { requests: server.requests } };
  });

  // Seed a deterministic payment → order → customer graph for the POS
  // registration integration test. The body carries Square WIRE-shape
  // (snake_case) objects keyed by id; the GET routes above serve them back so
  // the `processPosSale` worker's SDK calls resolve to known data.
  //   { payments?: { [id]: paymentObj },
  //     orders?:   { [id]: orderObj },
  //     customers?:{ [id]: customerObj } }
  server.post('/_mock/pos-fixture', (req) => {
    const body = (req.body ?? {}) as {
      payments?: Record<string, Record<string, unknown>>;
      orders?: Record<string, Record<string, unknown>>;
      customers?: Record<string, Record<string, unknown>>;
    };
    for (const [id, obj] of Object.entries(body.payments ?? {})) {
      posFixturePayments.set(id, obj);
    }
    for (const [id, obj] of Object.entries(body.orders ?? {})) {
      posFixtureOrders.set(id, obj);
    }
    for (const [id, obj] of Object.entries(body.customers ?? {})) {
      posFixtureCustomers.set(id, obj);
    }
    return { status: 200, body: { ok: true } };
  });

  // Move a catalog object's version without changing anything else: what a
  // Dashboard edit, or Square's own bookkeeping, does to a live item.
  server.post('/_mock/catalog/:objectId/touch', (req) => {
    const stored = catalogObjects.get(req.params['objectId']);
    if (!stored) {
      return { status: 404, body: { error: 'unknown catalog object' } };
    }
    catalogVersionClock++;
    stored['version'] = catalogVersionClock;
    return { status: 200, body: { object: stored } };
  });

  // Read a catalog object back as Square holds it.
  server.get('/_mock/catalog/:objectId', (req) => {
    const stored = catalogObjects.get(req.params['objectId']);
    if (!stored) {
      return { status: 404, body: { error: 'unknown catalog object' } };
    }
    return { status: 200, body: { object: stored } };
  });

  // Make the next payment fail, so a test can exercise a declined card and the
  // retry that follows it (legacy #864). Real Square answers 402 with an error code.
  server.post('/_mock/decline-next-payment', (req) => {
    const body = (req.body ?? {}) as { code?: string };
    declineNextPayment = body.code ?? 'CARD_DECLINED';
    return { status: 200, body: { ok: true } };
  });

  // Make every refund of these payments fail, until the next call or a reset:
  // { paymentIds: [...] }.
  server.post('/_mock/fail-refunds', (req) => {
    const body = (req.body ?? {}) as { paymentIds?: string[] };
    failingRefunds.clear();
    for (const id of body.paymentIds ?? []) failingRefunds.add(id);
    return { status: 200, body: { ok: true } };
  });

  // Seed cards on file, in Square wire shape, keyed by card id. This is the
  // state a card saved in the Square app leaves behind (#81).
  server.post('/_mock/cards', (req) => {
    const body = (req.body ?? {}) as Record<string, Record<string, unknown>>;
    for (const [id, obj] of Object.entries(body)) {
      cardsOnFile.set(id, { id, ...obj });
    }
    return { status: 200, body: { ok: true } };
  });
}

/**
 * Craft Club routes: Square customers, cards on file, and subscriptions.
 * Split out to keep `registerSquareRoutes` readable.
 */
/**
 * Reserved / non-deliverable TLDs (RFC 2606 + RFC 6761) that real Square's
 * Customers Search rejects as invalid email. CreateCustomer is more lenient.
 */
const SEARCH_REJECTED_TLDS = new Set(['test', 'example', 'invalid', 'localhost']);

/** True if real Square's Customers Search would reject this email filter. */
function isSearchRejectedEmail(email: string): boolean {
  const domain = email.split('@')[1];
  if (!domain) return false;
  const tld = domain.split('.').pop()?.toLowerCase();
  return !!tld && SEARCH_REJECTED_TLDS.has(tld);
}

/** Pull the email out of a Customers Search body's exact/fuzzy filter. */
function extractSearchEmail(body: unknown): string | undefined {
  const filter = (
    body as {
      query?: { filter?: { email_address?: { exact?: string; fuzzy?: string } } };
    }
  )?.query?.filter?.email_address;
  return filter?.exact ?? filter?.fuzzy;
}

function registerCraftClubRoutes(server: SquareMockServer): void {
  // Search customers by email (upsert lookup). Default: none found → caller
  // proceeds to create. Returns an empty list so each test starts clean.
  //
  // Real Square's Customers Search validates the email filter MORE strictly
  // than CreateCustomer and rejects some addresses with INVALID_VALUE — e.g.
  // reserved/undeliverable TLDs (.test/.example/.invalid/.localhost). The mock
  // mirrors that so integration tests catch the class of bug where a customer
  // upsert doesn't tolerate a search failure (fixed in legacy #634: fall through to
  // create). Real customer emails (deliverable domains) still return empty.
  server.post('/v2/customers/search', (req) => {
    const email = extractSearchEmail(req.body);
    if (email && isSearchRejectedEmail(email)) {
      return {
        status: 400,
        body: {
          errors: [
            {
              category: 'INVALID_REQUEST_ERROR',
              code: 'INVALID_VALUE',
              detail:
                'The provided email address is invalid. For more information, please refer to the Search endpoint technical reference.',
              field: 'email',
            },
          ],
        },
      };
    }
    return { status: 200, body: { customers: [] } };
  });

  // Create customer
  server.post('/v2/customers', (req) => {
    const body = req.body as Record<string, unknown>;
    customerCounter++;
    const id = `mock-customer-${customerCounter}`;
    const customer = {
      id,
      given_name: body['given_name'],
      family_name: body['family_name'],
      email_address: body['email_address'],
      phone_number: body['phone_number'],
      created_at: new Date().toISOString(),
    };
    return { status: 200, body: { customer } };
  });

  // Create card on file (from a Web Payments SDK nonce).
  //
  // Real Square REQUIRES a `verification_token` (from the client's
  // verifyBuyer({ intent: 'STORE' }) SCA step) to vault a card on file, and
  // rejects the request without it. The mock enforces the same contract so that
  // integration tests catch a missing token — a gap that previously only the
  // real-Square e2e (legacy #622) could surface.
  server.post('/v2/cards', (req) => {
    const body = req.body as Record<string, unknown>;
    const cardKey = String(body['idempotency_key'] ?? '');
    if (!cardKey || cardKey.length > 45) {
      return {
        status: 400,
        body: {
          errors: [
            {
              category: 'INVALID_REQUEST_ERROR',
              code: 'VALUE_TOO_LONG',
              detail: 'Field must not be greater than 45 length',
              field: 'idempotency_key',
            },
          ],
        },
      };
    }
    const verificationToken = body['verification_token'];
    if (typeof verificationToken !== 'string' || verificationToken.length === 0) {
      return {
        status: 400,
        body: {
          errors: [
            {
              category: 'INVALID_REQUEST_ERROR',
              code: 'MISSING_REQUIRED_PARAMETER',
              detail:
                'Missing required parameter: verification_token. A STORE-intent verifyBuyer token is required to store a card on file.',
              field: 'verification_token',
            },
          ],
        },
      };
    }
    cardCounter++;
    const id = `ccof:mock-card-${cardCounter}`;
    const cardInput = (body['card'] as Record<string, unknown>) ?? {};
    const card = {
      id,
      card_brand: 'VISA',
      last_4: '1111',
      customer_id: cardInput['customer_id'],
      cardholder_name: cardInput['cardholder_name'],
      enabled: true,
    };
    cardsOnFile.set(id, card);
    return { status: 200, body: { card } };
  });

  // List cards on file. Real Square caps a page at 25 and returns a cursor;
  // the mock paginates at 2 so the SDK's Page iteration is genuinely exercised
  // rather than always fitting in one response (#81).
  server.get('/v2/cards', (req) => {
    const includeDisabled = req.query['include_disabled'] === 'true';
    const all = [...cardsOnFile.values()].filter(
      (c) => includeDisabled || c['enabled'] !== false
    );

    const PAGE = 2;
    const cursor = req.query['cursor'];
    const start = cursor ? Number(cursor) : 0;
    const slice = all.slice(start, start + PAGE);
    const next = start + PAGE < all.length ? String(start + PAGE) : undefined;

    return {
      status: 200,
      body: next ? { cards: slice, cursor: next } : { cards: slice },
    };
  });

  // Disable a card on file (used when a customer replaces the card behind a
  // card-on-file agreement — the old card is detached).
  server.post('/v2/cards/:cardId/disable', (req) => {
    const card = {
      id: req.params['cardId'],
      card_brand: 'VISA',
      last_4: '1111',
      enabled: false,
    };
    return { status: 200, body: { card } };
  });

  // Create subscription
  server.post('/v2/subscriptions', (req) => {
    const body = req.body as Record<string, unknown>;
    subscriptionCounter++;
    const id = `mock-subscription-${subscriptionCounter}`;
    const subscription = {
      id,
      location_id: body['location_id'],
      plan_variation_id: body['plan_variation_id'],
      customer_id: body['customer_id'],
      card_id: body['card_id'],
      status: 'ACTIVE',
      charged_through_date: '2026-07-26',
      created_at: new Date().toISOString(),
    };
    subscriptions.set(id, subscription);
    return { status: 200, body: { subscription } };
  });

  // Cancel subscription (used by self-service management in a later phase)
  server.post('/v2/subscriptions/:subscriptionId/cancel', (req) => {
    const existing = subscriptions.get(req.params['subscriptionId']);
    const subscription = {
      ...(existing ?? { id: req.params['subscriptionId'] }),
      status: 'CANCELED',
      canceled_date: '2026-08-26',
    };
    subscriptions.set(req.params['subscriptionId'], subscription);
    return { status: 200, body: { subscription } };
  });

  // Update subscription (e.g. swap the card on file)
  server.put('/v2/subscriptions/:subscriptionId', (req) => {
    const body = req.body as Record<string, unknown>;
    const patch = (body['subscription'] as Record<string, unknown>) ?? {};
    const existing = subscriptions.get(req.params['subscriptionId']) ?? {
      id: req.params['subscriptionId'],
    };
    const subscription = { ...existing, ...patch };
    subscriptions.set(req.params['subscriptionId'], subscription);
    return { status: 200, body: { subscription } };
  });

  // Pause subscription (admin action)
  server.post('/v2/subscriptions/:subscriptionId/pause', (req) => {
    const existing = subscriptions.get(req.params['subscriptionId']) ?? {
      id: req.params['subscriptionId'],
    };
    const subscription = { ...existing, status: 'PAUSED' };
    subscriptions.set(req.params['subscriptionId'], subscription);
    return { status: 200, body: { subscription } };
  });

  // Resume subscription (admin action)
  server.post('/v2/subscriptions/:subscriptionId/resume', (req) => {
    const existing = subscriptions.get(req.params['subscriptionId']) ?? {
      id: req.params['subscriptionId'],
    };
    const subscription = { ...existing, status: 'ACTIVE' };
    subscriptions.set(req.params['subscriptionId'], subscription);
    return { status: 200, body: { subscription } };
  });
}

/**
 * Reset Square mock state between tests.
 */
export function resetSquareState(): void {
  orderCounter = 0;
  paymentCounter = 0;
  refundCounter = 0;
  refundsByIdempotencyKey.clear();
  failingRefunds.clear();
  catalogCounter = 0;
  catalogObjects.clear();
  catalogVersionClock = 0;
  imageCounter = 0;
  inventoryChangeCounter = 0;
  customerCounter = 0;
  cardCounter = 0;
  cardsOnFile.clear();
  subscriptionCounter = 0;
  paymentLinkCounter = 0;
  payments.clear();
  paymentsByIdempotencyKey.clear();
  requestsByIdempotencyKey.clear();
  declineNextPayment = null;
  createdOrders.clear();
  subscriptions.clear();
  posFixturePayments.clear();
  posFixtureOrders.clear();
  posFixtureCustomers.clear();
}
