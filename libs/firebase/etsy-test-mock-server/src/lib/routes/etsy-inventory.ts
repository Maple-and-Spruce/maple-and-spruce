/**
 * Etsy v3 inventory, listing-state and receipt routes.
 *
 * Inventory starts as the seeded listing's (`seedToEtsyListing(...).inventory`)
 * and is then replaced by each PUT, as Etsy's full-replacement endpoint does,
 * so a test can read back exactly what our code left on the listing. PUT
 * bodies carry price as a decimal; it is stored back in Etsy's
 * `{ amount, divisor }` shape so a following GET looks like Etsy's.
 *
 * Receipts are seeded with POST /_mock/receipts and served by
 * GET /shops/:shopId/receipts, filtered by `min_created` like the real one.
 */
import type { EtsyMockServer } from '../etsy-mock-server';
import { getListingById, seedToEtsyListing, setListingState } from '../listing-fixtures';

interface MockOffering {
  offering_id: number;
  quantity: number;
  is_enabled: boolean;
  is_deleted: boolean;
  price: { amount: number; divisor: number; currency_code: string };
}

interface MockInventory {
  products: Array<{
    product_id: number;
    sku: string;
    is_deleted: boolean;
    offerings: MockOffering[];
    property_values: unknown[];
  }>;
  price_on_property: number[];
  quantity_on_property: number[];
  sku_on_property: number[];
}

/** Minimal receipt shape `pollEtsyOrders` reads. Invent every person. */
export interface MockReceiptSeed {
  receipt_id: number;
  order_id: number;
  status: string;
  create_timestamp: number;
  transactions: Array<{
    transaction_id: number;
    listing_id: number;
    product_id: number;
    quantity: number;
    price: { amount: number; divisor: number; currency_code: string };
    title?: string;
    sku?: string;
  }>;
}

const inventories = new Map<number, MockInventory>();
let receipts: MockReceiptSeed[] = [];

export function resetInventoryState(): void {
  inventories.clear();
  receipts = [];
}

function inventoryFor(listingId: number): MockInventory | undefined {
  const stored = inventories.get(listingId);
  if (stored) return stored;
  const seed = getListingById(listingId);
  if (!seed) return undefined;
  const inventory = seedToEtsyListing(seed)['inventory'] as MockInventory;
  inventories.set(listingId, inventory);
  return inventory;
}

export function registerEtsyInventoryRoutes(server: EtsyMockServer): void {
  server.get('/v3/application/listings/:listingId/inventory', (req) => {
    const id = Number(req.params['listingId']);
    const inventory = inventoryFor(id);
    if (!inventory) {
      return { status: 404, body: { error: `Listing ${id} not found` } };
    }
    return { status: 200, body: inventory };
  });

  server.route('PUT', '/v3/application/listings/:listingId/inventory', (req) => {
    const id = Number(req.params['listingId']);
    const current = inventoryFor(id);
    if (!current) {
      return { status: 404, body: { error: `Listing ${id} not found` } };
    }
    const body = req.body as {
      products?: Array<{
        sku: string;
        offerings: Array<{ price: number; quantity: number; is_enabled: boolean }>;
        property_values?: unknown[];
      }>;
    };
    if (!Array.isArray(body?.products)) {
      return { status: 400, body: { error: 'products is required' } };
    }
    // Server fields in a PUT are rejected by Etsy; mirror that.
    const json = JSON.stringify(body);
    if (/"(product_id|offering_id|is_deleted)"/.test(json)) {
      return { status: 400, body: { error: 'server-only fields in PUT' } };
    }

    const next: MockInventory = {
      ...current,
      products: body.products.map((p, i) => ({
        product_id: current.products[i]?.product_id ?? id * 10 + i,
        sku: p.sku,
        is_deleted: false,
        offerings: p.offerings.map((o, j) => ({
          offering_id: current.products[i]?.offerings[j]?.offering_id ?? id * 100 + i,
          quantity: o.quantity,
          is_enabled: o.is_enabled,
          is_deleted: false,
          price: { amount: Math.round(o.price * 100), divisor: 100, currency_code: 'USD' },
        })),
        property_values: p.property_values ?? [],
      })),
    };
    inventories.set(id, next);
    return { status: 200, body: next };
  });

  server.route('PATCH', '/v3/application/shops/:shopId/listings/:listingId', (req) => {
    const id = Number(req.params['listingId']);
    const seed = getListingById(id);
    if (!seed) {
      return { status: 404, body: { error: `Listing ${id} not found` } };
    }
    const body = (req.body ?? {}) as Record<string, string>;
    if (body['state']) {
      setListingState(id, body['state'] as typeof seed.state);
    }
    return { status: 200, body: seedToEtsyListing(getListingById(id)!) };
  });

  server.get('/v3/application/shops/:shopId/receipts', (req) => {
    const minCreated = Number(req.query['min_created'] ?? 0);
    const results = receipts.filter((r) => r.create_timestamp >= minCreated);
    return { status: 200, body: { count: results.length, results } };
  });

  server.post('/_mock/receipts', (req) => {
    const body = req.body as { receipts?: MockReceiptSeed[] } | undefined;
    if (!body || !Array.isArray(body.receipts)) {
      return { status: 400, body: { error: 'Expected { receipts: MockReceiptSeed[] }' } };
    }
    receipts = body.receipts;
    return { status: 200, body: { ok: true, count: receipts.length } };
  });

  // Recorded requests, for tests to assert what our functions sent to Etsy.
  server.get('/_mock/requests', () => ({
    status: 200,
    body: {
      requests: server.requests
        .filter((r) => !r.path.startsWith('/_mock/'))
        .map((r) => ({ method: r.method, path: r.path, body: r.body })),
    },
  }));
}
