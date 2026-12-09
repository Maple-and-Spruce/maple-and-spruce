/**
 * Thin client for interacting with the Etsy mock server *from the test
 * process*. The mock server itself runs in its own process (started via
 * tools/run-integration-tests.sh), so tests POST fixture updates to it
 * over HTTP and read recorded requests the same way.
 *
 * Endpoints added here are served by a tiny admin router registered in
 * create-etsy-mock-server so tests can drive the mock's state without
 * any shared-memory coupling.
 */
import { EMULATOR_CONFIG } from '@maple/firebase/integration-test-utils';
import type {
  MockListingSeed,
  MockReceiptSeed,
} from '@maple/firebase/etsy-test-mock-server';

export async function setMockListings(seeds: MockListingSeed[]): Promise<void> {
  const res = await fetch(
    `${EMULATOR_CONFIG.etsyMockServerUrl}/_mock/listings`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seeds }),
    }
  );
  if (!res.ok) {
    throw new Error(`Failed to seed listings: ${res.status} ${await res.text()}`);
  }
}

export async function resetMock(): Promise<void> {
  const res = await fetch(
    `${EMULATOR_CONFIG.etsyMockServerUrl}/_mock/reset`,
    { method: 'POST' }
  );
  if (!res.ok) {
    throw new Error(`Failed to reset mock: ${res.status}`);
  }
}

export interface ShopsMockConfig {
  shape?: 'paginated' | 'top-level' | 'empty-results';
  status?: number;
  shopId?: number;
}

/** Control what shape `GET /users/:id/shops` returns. */
export async function setShopsMockConfig(
  config: ShopsMockConfig
): Promise<void> {
  const res = await fetch(
    `${EMULATOR_CONFIG.etsyMockServerUrl}/_mock/shops-config`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    }
  );
  if (!res.ok) {
    throw new Error(`Failed to set shops config: ${res.status}`);
  }
}

export interface EtsyRecordedRequest {
  method: string;
  path: string;
  body: unknown;
}

/** Requests our functions sent to the Etsy mock since the last reset. */
export async function getEtsyRequests(): Promise<EtsyRecordedRequest[]> {
  const res = await fetch(`${EMULATOR_CONFIG.etsyMockServerUrl}/_mock/requests`);
  if (!res.ok) {
    throw new Error(`Failed to read Etsy mock requests: ${res.status}`);
  }
  return ((await res.json()) as { requests: EtsyRecordedRequest[] }).requests;
}

/** Seed the receipts `GET /shops/:id/receipts` returns. */
export async function setMockReceipts(receipts: MockReceiptSeed[]): Promise<void> {
  const res = await fetch(`${EMULATOR_CONFIG.etsyMockServerUrl}/_mock/receipts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ receipts }),
  });
  if (!res.ok) {
    throw new Error(`Failed to seed receipts: ${res.status} ${await res.text()}`);
  }
}

/** The listing's inventory as the mock now holds it (after any PUTs). */
export async function getMockInventory(listingId: number): Promise<{
  products: Array<{
    product_id: number;
    sku: string;
    offerings: Array<{ quantity: number; is_enabled: boolean }>;
  }>;
}> {
  const res = await fetch(
    `${EMULATOR_CONFIG.etsyMockServerUrl}/v3/application/listings/${listingId}/inventory`
  );
  if (!res.ok) {
    throw new Error(`Failed to read mock inventory: ${res.status}`);
  }
  return res.json();
}

/** The listing as the mock now holds it (state changes from PATCH). */
export async function getMockListing(listingId: number): Promise<{ state: string }> {
  const res = await fetch(
    `${EMULATOR_CONFIG.etsyMockServerUrl}/v3/application/listings/${listingId}`
  );
  if (!res.ok) {
    throw new Error(`Failed to read mock listing: ${res.status}`);
  }
  return res.json();
}
