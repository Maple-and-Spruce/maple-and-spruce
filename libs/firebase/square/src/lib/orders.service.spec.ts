import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OrdersService } from './orders.service';

function createMockClient() {
  return {
    orders: {
      create: vi.fn(),
      get: vi.fn(),
      pay: vi.fn(),
      search: vi.fn(),
      batchGet: vi.fn(),
    },
  };
}

describe('OrdersService', () => {
  let mockClient: ReturnType<typeof createMockClient>;
  let service: OrdersService;

  beforeEach(() => {
    vi.clearAllMocks();
    mockClient = createMockClient();
    // oxlint-disable-next-line typescript/no-explicit-any
    service = new OrdersService(mockClient as any);
  });

  describe('payOrder', () => {
    it('pays the order with every payment and returns its state', async () => {
      mockClient.orders.pay.mockResolvedValue({
        order: { id: 'order-1', state: 'COMPLETED' },
      });

      const result = await service.payOrder({
        orderId: 'order-1',
        paymentIds: ['gc-pay', 'card-pay'],
        idempotencyKey: 'pay-reg-1',
      });

      expect(mockClient.orders.pay).toHaveBeenCalledWith({
        orderId: 'order-1',
        idempotencyKey: 'pay-reg-1',
        paymentIds: ['gc-pay', 'card-pay'],
      });
      expect(result).toEqual({ orderId: 'order-1', state: 'COMPLETED' });
    });

    it('throws on Square errors', async () => {
      mockClient.orders.pay.mockResolvedValue({
        errors: [{ code: 'BAD_REQUEST', detail: 'payment not approved' }],
      });
      await expect(
        service.payOrder({ orderId: 'o', paymentIds: ['p'], idempotencyKey: 'k' })
      ).rejects.toThrow('payment not approved');
    });

    it('throws when no order comes back', async () => {
      mockClient.orders.pay.mockResolvedValue({});
      await expect(
        service.payOrder({ orderId: 'o', paymentIds: ['p'], idempotencyKey: 'k' })
      ).rejects.toThrow('no order');
    });
  });

  describe('createOrder', () => {
    it('sells a gift card as an untaxed GIFT_CARD line and returns its uid', async () => {
      mockClient.orders.create.mockResolvedValue({
        order: {
          id: 'order-gc',
          totalMoney: { amount: BigInt(5000) },
          totalTaxMoney: { amount: BigInt(0) },
          lineItems: [{ uid: 'line-1', name: 'Gift card', itemType: 'GIFT_CARD' }],
        },
      });

      const result = await service.createOrder({
        locationId: 'LOC',
        idempotencyKey: 'key-1',
        referenceId: 'giftcard-abc',
        lineItems: [
          { name: 'Gift card', quantity: '1', basePriceCents: 5000, itemType: 'GIFT_CARD' },
        ],
        taxes: [],
      });

      const sent = mockClient.orders.create.mock.calls[0][0];
      expect(sent.order.lineItems).toEqual([
        {
          name: 'Gift card',
          quantity: '1',
          itemType: 'GIFT_CARD',
          basePriceMoney: { amount: BigInt(5000), currency: 'USD' },
        },
      ]);
      expect(sent.order.taxes).toEqual([]);
      expect(result).toEqual({
        orderId: 'order-gc',
        totalCents: 5000,
        taxCents: 0,
        lineItems: [{ uid: 'line-1', name: 'Gift card', itemType: 'GIFT_CARD' }],
      });
    });

    it('leaves itemType off an ordinary line', async () => {
      mockClient.orders.create.mockResolvedValue({
        order: { id: 'order-1', totalMoney: { amount: BigInt(4770) } },
      });

      const result = await service.createOrder({
        locationId: 'LOC',
        idempotencyKey: 'key-2',
        lineItems: [{ name: 'Pottery', quantity: '1', basePriceCents: 4500 }],
        taxes: [{ name: 'WV Sales Tax', percentage: '6', scope: 'ORDER' }],
      });

      const line = mockClient.orders.create.mock.calls[0][0].order.lineItems[0];
      expect(line).not.toHaveProperty('itemType');
      expect(result.lineItems).toEqual([]);
    });

    it('throws Square errors', async () => {
      mockClient.orders.create.mockResolvedValue({
        errors: [{ code: 'BAD_REQUEST', detail: 'nope' }],
      });
      await expect(
        service.createOrder({ locationId: 'L', idempotencyKey: 'k', lineItems: [], taxes: [] })
      ).rejects.toThrow('Square order error: nope');
    });
  });

  describe('getOrder', () => {
    it('fetches an order and maps its fields', async () => {
      mockClient.orders.get.mockResolvedValue({
        order: {
          id: 'order-1',
          referenceId: 'reg-abc',
          customerId: 'cust-1',
          totalMoney: { amount: BigInt(4770), currency: 'USD' },
          lineItems: [
            {
              catalogObjectId: 'VAR_A',
              name: 'Pottery 101',
              quantity: '2',
              basePriceMoney: { amount: BigInt(2250) },
              grossSalesMoney: { amount: BigInt(4500) },
              totalTaxMoney: { amount: BigInt(270) },
              totalMoney: { amount: BigInt(4770) },
            },
          ],
        },
      });

      const result = await service.getOrder('order-1');

      expect(mockClient.orders.get).toHaveBeenCalledWith({ orderId: 'order-1' });
      expect(result).toEqual({
        orderId: 'order-1',
        referenceId: 'reg-abc',
        customerId: 'cust-1',
        totalCents: 4770,
        lineItems: [
          {
            catalogObjectId: 'VAR_A',
            name: 'Pottery 101',
            quantity: 2,
            basePriceCents: 2250,
            grossSalesCents: 4500,
            totalTaxCents: 270,
            totalCents: 4770,
          },
        ],
      });
    });

    it('leaves referenceId/customerId undefined and quantity defaulting when absent', async () => {
      mockClient.orders.get.mockResolvedValue({
        order: {
          id: 'order-2',
          totalMoney: { amount: BigInt(0) },
          lineItems: [
            { catalogObjectId: 'VAR_B', name: 'Misc' },
          ],
        },
      });

      const result = await service.getOrder('order-2');

      expect(result.referenceId).toBeUndefined();
      expect(result.customerId).toBeUndefined();
      expect(result.lineItems[0].quantity).toBe(1);
      expect(result.lineItems[0].basePriceCents).toBeUndefined();
    });

    it('handles an order with no line items', async () => {
      mockClient.orders.get.mockResolvedValue({
        order: { id: 'order-3', totalMoney: { amount: BigInt(100) } },
      });

      const result = await service.getOrder('order-3');

      expect(result.lineItems).toEqual([]);
    });

    it('throws with Square error detail when the response has errors', async () => {
      mockClient.orders.get.mockResolvedValue({
        errors: [{ code: 'NOT_FOUND', detail: 'Order not found' }],
      });

      await expect(service.getOrder('order-missing')).rejects.toThrow(
        'Square get order error: Order not found'
      );
    });

    it('throws when the order is not in the response', async () => {
      mockClient.orders.get.mockResolvedValue({});

      await expect(service.getOrder('order-x')).rejects.toThrow(
        'Square order not found: order-x'
      );
    });
  });

  describe('searchOrderIdsForCustomers (#332)', () => {
    const since = new Date('2024-11-08T15:00:00Z');
    const until = new Date('2026-11-08T15:00:00Z');

    it('searches one location for the customers in the window, newest first', async () => {
      mockClient.orders.search.mockResolvedValue({ orderEntries: [{ orderId: 'o1' }, { orderId: 'o2' }] });
      const ids = await service.searchOrderIdsForCustomers({
        locationId: 'LOC-1',
        customerIds: ['cust-robin'],
        since,
        until,
      });
      expect([...ids]).toEqual(['o1', 'o2']);
      expect(mockClient.orders.search).toHaveBeenCalledWith({
        locationIds: ['LOC-1'],
        cursor: undefined,
        limit: 500,
        returnEntries: true,
        query: {
          filter: {
            customerFilter: { customerIds: ['cust-robin'] },
            dateTimeFilter: {
              createdAt: { startAt: since.toISOString(), endAt: until.toISOString() },
            },
          },
          sort: { sortField: 'CREATED_AT', sortOrder: 'DESC' },
        },
      });
    });

    it('follows the cursor up to the page bound', async () => {
      mockClient.orders.search.mockImplementation(async ({ cursor }: { cursor?: string }) => ({
        orderEntries: [{ orderId: `o-${cursor ?? 0}` }],
        cursor: `${Number(cursor ?? 0) + 1}`,
      }));
      const ids = await service.searchOrderIdsForCustomers({
        locationId: 'LOC-1',
        customerIds: ['c'],
        since,
        until,
        maxPages: 3,
      });
      expect(ids.size).toBe(3);
      expect(mockClient.orders.search).toHaveBeenCalledTimes(3);
    });

    it('asks nothing for no customers', async () => {
      const ids = await service.searchOrderIdsForCustomers({
        locationId: 'LOC-1',
        customerIds: [],
        since,
        until,
      });
      expect(ids.size).toBe(0);
      expect(mockClient.orders.search).not.toHaveBeenCalled();
    });

    it('throws on Square errors', async () => {
      mockClient.orders.search.mockResolvedValue({ errors: [{ code: 'BAD', detail: 'bad sort' }] });
      await expect(
        service.searchOrderIdsForCustomers({ locationId: 'L', customerIds: ['c'], since, until })
      ).rejects.toThrow(/bad sort/);
    });
  });

  describe('searchSales', () => {
    const since = new Date('2026-09-01T04:00:00Z');
    const until = new Date('2026-10-14T19:10:00Z');
    const search = () => service.searchSales({ locationId: 'LOC-1', since, until });
    const usd = (amount: number) => ({ amount: BigInt(amount), currency: 'USD' as const });

    /** Answers each of the two searches with its own orders. */
    const answer = (byState: { COMPLETED?: object[]; OPEN?: object[] }) =>
      mockClient.orders.search.mockImplementation(async ({ query }) => ({
        orders: byState[query.filter.stateFilter.states[0] as 'OPEN' | 'COMPLETED'] ?? [],
      }));

    it('asks for closed orders by when they closed, and open ones by when they were made', async () => {
      answer({});
      await search();
      const range = { startAt: since.toISOString(), endAt: until.toISOString() };
      const queries = mockClient.orders.search.mock.calls.map(([request]) => request);
      expect(queries).toEqual([
        expect.objectContaining({
          locationIds: ['LOC-1'],
          limit: 500,
          query: {
            filter: {
              stateFilter: { states: ['COMPLETED'] },
              dateTimeFilter: { closedAt: range },
            },
            sort: { sortField: 'CLOSED_AT', sortOrder: 'ASC' },
          },
        }),
        expect.objectContaining({
          query: {
            filter: { stateFilter: { states: ['OPEN'] }, dateTimeFilter: { createdAt: range } },
            sort: { sortField: 'CREATED_AT', sortOrder: 'ASC' },
          },
        }),
      ]);
    });

    it('reads a sale before tax, with its discount and payment', async () => {
      answer({
        COMPLETED: [
          {
            id: 'o1',
            closedAt: '2026-10-02T16:00:00Z',
            referenceId: 'reg-1',
            tenders: [{ id: 'pay-1', paymentId: 'pay-1' }],
            totalServiceChargeMoney: usd(150),
            lineItems: [
              {
                itemType: 'ITEM',
                name: 'Mug',
                catalogObjectId: 'var-1',
                quantity: '1',
                grossSalesMoney: usd(2000),
                totalDiscountMoney: usd(500),
                totalTaxMoney: usd(90),
                totalMoney: usd(1590),
              },
            ],
          },
        ],
      });
      expect(await search()).toEqual([
        {
          id: 'o1',
          recognizedAt: new Date('2026-10-02T16:00:00Z'),
          referenceId: 'reg-1',
          paymentIds: ['pay-1'],
          serviceChargeCents: 150,
          returns: [],
          lines: [
            {
              itemType: 'ITEM',
              name: 'Mug',
              catalogObjectId: 'var-1',
              grossCents: 2000,
              discountCents: 500,
            },
          ],
        },
      ]);
    });

    it('counts a hosted checkout order left open once it is paid, and no other open order', async () => {
      const createdAt = '2026-10-10T18:45:00Z';
      const paid = { id: 't1', createdAt: '2026-10-10T18:46:00Z', cardDetails: { status: 'CAPTURED' } };
      const declined = { ...paid, id: 't0', createdAt, cardDetails: { status: 'FAILED' } };
      answer({
        OPEN: [
          { id: 'paid', createdAt, netAmountDueMoney: usd(0), tenders: [declined, paid] },
          { id: 'declined', createdAt, netAmountDueMoney: usd(5194), tenders: [declined] },
          { id: 'deposit', createdAt, netAmountDueMoney: usd(1000), tenders: [paid] },
          { id: 'unpaid', createdAt, netAmountDueMoney: usd(4240) },
          { id: 'free', createdAt, netAmountDueMoney: usd(0) },
        ],
      });
      const sales = await search();
      expect(sales.map((s) => s.id)).toEqual(['paid']);
      expect(sales[0].recognizedAt).toEqual(new Date('2026-10-10T18:46:00Z'));
    });

    it('keeps the closed copy of an order both searches return', async () => {
      const paid = {
        id: 'both',
        netAmountDueMoney: usd(0),
        tenders: [{ id: 't', createdAt: '2026-10-10T18:46:00Z' }],
      };
      answer({ OPEN: [paid], COMPLETED: [{ ...paid, closedAt: '2026-10-10T18:47:00Z' }] });
      const sales = await search();
      expect(sales).toHaveLength(1);
      expect(sales[0].recognizedAt).toEqual(new Date('2026-10-10T18:47:00Z'));
    });

    it('tells a refund of an item from a refund by amount', async () => {
      answer({
        COMPLETED: [
          {
            id: 'r1',
            closedAt: '2026-10-02T16:00:00Z',
            returns: [
              {
                sourceOrderId: 'o1',
                returnAmounts: { serviceChargeMoney: usd(25) },
                returnLineItems: [
                  // A figure typed at the register, handed back as that line.
                  {
                    itemType: 'CUSTOM_AMOUNT',
                    sourceLineItemUid: 'line-1',
                    grossReturnMoney: usd(1000),
                    totalDiscountMoney: usd(100),
                    totalMoney: usd(954),
                  },
                  { itemType: 'CUSTOM_AMOUNT', grossReturnMoney: usd(318), totalMoney: usd(318) },
                ],
              },
            ],
          },
        ],
      });
      const [sale] = await search();
      expect(sale.returns).toEqual([
        {
          sourceOrderId: 'o1',
          serviceChargeCents: 25,
          refundByAmountCents: 318,
          lines: [expect.objectContaining({ grossCents: 1000, discountCents: 100 })],
        },
      ]);
    });

    it('reads every page', async () => {
      mockClient.orders.search.mockImplementation(async ({ cursor, query }) => {
        if (query.filter.stateFilter.states[0] === 'OPEN') return { orders: [] };
        const page = Number(cursor ?? 0);
        return {
          orders: [{ id: `o${page}`, closedAt: '2026-10-02T16:00:00Z' }],
          cursor: page < 11 ? String(page + 1) : undefined,
        };
      });
      expect(await search()).toHaveLength(12);
    });

    it('fails rather than report part of the sales', async () => {
      mockClient.orders.search.mockResolvedValue({ orders: [], cursor: 'again' });
      await expect(search()).rejects.toThrow('too many pages');
      mockClient.orders.search.mockResolvedValue({ errors: [{ detail: 'bad sort' }] });
      await expect(search()).rejects.toThrow('Square search orders error: bad sort');
    });
  });

  describe('getSales', () => {
    it('asks in batches of 100', async () => {
      mockClient.orders.batchGet.mockImplementation(async ({ orderIds }) => ({
        orders: orderIds.map((id: string) => ({ id, closedAt: '2026-08-01T16:00:00Z' })),
      }));
      const ids = Array.from({ length: 101 }, (_, i) => `o${i}`);
      expect((await service.getSales('LOC-1', ids)).map((s) => s.id)).toEqual(ids);
      expect(mockClient.orders.batchGet).toHaveBeenCalledTimes(2);
    });

    it('throws on Square errors', async () => {
      mockClient.orders.batchGet.mockResolvedValue({ errors: [{ code: 'NOT_AUTHORIZED' }] });
      await expect(service.getSales('LOC-1', ['o1'])).rejects.toThrow('NOT_AUTHORIZED');
    });
  });
});
