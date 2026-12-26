/**
 * Square mock routes for reading sales back by date (#235).
 *
 * - POST /v2/orders/search          by state and date (gift-cards.ts answers a
 *                                   search by customer first)
 * - POST /v2/orders/batch-retrieve
 *
 * Test control:
 * - POST /_mock/sales-orders        seed orders: { orders: [wire order] }
 *
 * It lies the way Square does where that matters: a page holds two orders
 * whatever limit was asked for, `closed_at` finds only orders that have one, and
 * a sort that does not match the date filter is refused.
 */
import { SquareMockServer } from '../square-mock-server';

type Wire = Record<string, unknown>;

const PAGE_SIZE = 2;
const DATE_FIELDS = ['closed_at', 'created_at', 'updated_at'];

const orders = new Map<string, Wire>();

export function registerSalesOrderRoutes(server: SquareMockServer): void {
  // `/_mock/reset` is answered by square.ts; clear this file's state first.
  server.post('/_mock/reset', () => {
    resetSalesOrderState();
    return undefined;
  });

  server.post('/_mock/sales-orders', (req) => {
    for (const order of ((req.body ?? {}) as { orders: Wire[] }).orders) {
      orders.set(String(order['id']), order);
    }
    return { status: 200, body: { ok: true } };
  });

  server.post('/v2/orders/search', (req) => {
    const body = (req.body ?? {}) as Wire;
    const query = (body['query'] ?? {}) as Wire;
    const filter = (query['filter'] ?? {}) as Wire;
    const dates = (filter['date_time_filter'] ?? {}) as Record<
      string,
      { start_at: string; end_at: string }
    >;
    const field = DATE_FIELDS.find((f) => dates[f]);
    if (!field) return undefined;

    const sort = (query['sort'] ?? {}) as Wire;
    if (sort['sort_field'] !== field.toUpperCase()) {
      return {
        status: 400,
        body: {
          errors: [
            {
              category: 'INVALID_REQUEST_ERROR',
              code: 'BAD_REQUEST',
              detail: 'The sort field must match the date time filter.',
            },
          ],
        },
      };
    }

    const states = ((filter['state_filter'] ?? {}) as Wire)['states'] as string[] | undefined;
    const locations = body['location_ids'] as string[];
    const time = (at: unknown) => Date.parse(String(at));
    const matching = [...orders.values()].filter(
      (o) =>
        locations.includes(String(o['location_id'])) &&
        (!states || states.includes(String(o['state']))) &&
        o[field] !== undefined &&
        time(o[field]) >= time(dates[field].start_at) &&
        time(o[field]) <= time(dates[field].end_at)
    );
    const from = Number(body['cursor'] ?? 0);
    const next = from + PAGE_SIZE;
    return {
      status: 200,
      body: {
        orders: matching.slice(from, next),
        ...(next < matching.length ? { cursor: String(next) } : {}),
      },
    };
  });

  server.post('/v2/orders/batch-retrieve', (req) => {
    const ids = ((req.body ?? {}) as Wire)['order_ids'] as string[];
    return {
      status: 200,
      body: { orders: ids.map((id) => orders.get(id)).filter((o) => o !== undefined) },
    };
  });
}

export function resetSalesOrderState(): void {
  orders.clear();
}
