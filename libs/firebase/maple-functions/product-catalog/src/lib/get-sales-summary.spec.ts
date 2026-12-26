import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  searchSales: vi.fn(),
  getSales: vi.fn(),
  squareArgs: [] as unknown[][],
  findCreatedSince: vi.fn(),
  findRegistration: vi.fn(),
  findCharges: vi.fn(),
  findInvoices: vi.fn(),
  findClasses: vi.fn(),
  findProducts: vi.fn(),
  lessonItems: vi.fn(),
  findPosLessons: vi.fn(),
}));

vi.mock('@maple/firebase/square', () => ({
  Square: class {
    locationId = 'LOC-1';
    ordersService = { searchSales: mocks.searchSales, getSales: mocks.getSales };
    constructor(...args: unknown[]) {
      mocks.squareArgs.push(args);
    }
  },
}));
vi.mock('@maple/firebase/database', () => ({
  RegistrationRepository: {
    findCreatedSince: mocks.findCreatedSince,
    findById: mocks.findRegistration,
  },
  LessonScheduledChargeRepository: { findAll: mocks.findCharges },
  InvoiceRepository: { findAll: mocks.findInvoices },
  ClassRepository: { findAll: mocks.findClasses },
  ProductRepository: { findAll: mocks.findProducts },
  PosLessonConfigRepository: { getLessonCatalogObjectIds: mocks.lessonItems },
  PosLessonAttributionRepository: { findAll: mocks.findPosLessons },
}));

import type { SquareSaleOrder } from '@maple/ts/domain';
import { getSalesSummary } from './get-sales-summary';

const NOW = new Date('2026-10-14T19:10:00.000Z');
const secrets = { SQUARE_ACCESS_TOKEN: 'token' };
const strings = { SQUARE_LOCATION_ID: 'LOC-1' };

const sale = (id: string, over: Partial<SquareSaleOrder> = {}): SquareSaleOrder => ({
  id,
  recognizedAt: new Date('2026-10-14T15:00:00Z'),
  paymentIds: [],
  lines: [{ itemType: 'ITEM', grossCents: 1000, discountCents: 0 }],
  serviceChargeCents: 0,
  returns: [],
  ...over,
});

const run = () => getSalesSummary({}, {} as never, secrets as never, strings as never);
const splitToday = async () =>
  Object.fromEntries((await run()).summary.today.split.map((s) => [s.category, s.netCents]));

describe('getSalesSummary', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    vi.clearAllMocks();
    mocks.squareArgs.length = 0;
    mocks.searchSales.mockResolvedValue([]);
    mocks.getSales.mockResolvedValue([]);
    mocks.findRegistration.mockResolvedValue(undefined);
    for (const list of [
      mocks.findCreatedSince,
      mocks.findCharges,
      mocks.findInvoices,
      mocks.findClasses,
      mocks.findProducts,
      mocks.lessonItems,
      mocks.findPosLessons,
    ]) {
      list.mockResolvedValue([]);
    }
  });
  afterEach(() => vi.useRealTimers());

  it('reads the default Square account, back to the 1st of last month', async () => {
    const { asOf } = await run();
    expect(asOf).toEqual(NOW);
    // No third argument: that is what would point it at Music Together's.
    expect(mocks.squareArgs).toEqual([[secrets, strings]]);
    expect(mocks.searchSales).toHaveBeenCalledWith({
      locationId: 'LOC-1',
      since: new Date('2026-09-01T04:00:00.000Z'),
      until: NOW,
    });
  });

  it('places a web order whose registration is older than the period', async () => {
    mocks.searchSales.mockResolvedValue([sale('o1', { referenceId: 'reg-old' })]);
    mocks.findRegistration.mockResolvedValue({ id: 'reg-old', source: 'web' });
    expect(await splitToday()).toEqual({ shop: 0, classes: 1000, lessons: 0, other: 0 });
    expect(mocks.findRegistration).toHaveBeenCalledWith('reg-old');
  });

  it('does not look up a registration it has, or one for a gift card order', async () => {
    mocks.findCreatedSince.mockResolvedValue([{ id: 'reg-1', source: 'web' }]);
    mocks.searchSales.mockResolvedValue([
      sale('o1', { referenceId: 'reg-1' }),
      sale('o2', {
        referenceId: 'gift-1',
        lines: [{ itemType: 'GIFT_CARD', grossCents: 5000, discountCents: 0 }],
      }),
    ]);
    expect(await splitToday()).toMatchObject({ classes: 1000, other: 0 });
    expect(mocks.findRegistration).not.toHaveBeenCalled();
  });

  it('counts a card-on-file lesson charge once, as a lesson', async () => {
    mocks.searchSales.mockResolvedValue([
      sale('o1', {
        paymentIds: ['pay-1'],
        lines: [{ itemType: 'CUSTOM_AMOUNT', grossCents: 16500, discountCents: 0 }],
      }),
    ]);
    mocks.findCharges.mockResolvedValue([{ squarePaymentId: 'pay-1' }]);
    const { today } = (await run()).summary;
    expect(today.current).toMatchObject({ netCents: 16500, transactions: 1 });
    expect(mocks.findCharges).toHaveBeenCalledWith({ status: 'paid' });
    expect(await splitToday()).toMatchObject({ lessons: 16500 });
  });

  it('reads the catalog only when something sold came from it', async () => {
    mocks.searchSales.mockResolvedValue([sale('o1')]);
    await run();
    expect(mocks.findProducts).not.toHaveBeenCalled();

    mocks.searchSales.mockResolvedValue([
      sale('o1', {
        lines: [{ itemType: 'ITEM', catalogObjectId: 'var-mug', grossCents: 1000, discountCents: 0 }],
      }),
    ]);
    mocks.findProducts.mockResolvedValue([{ variants: [{ squareVariationId: 'var-mug' }] }]);
    expect(await splitToday()).toMatchObject({ shop: 1000 });
  });

  it('fetches the sale behind an older return to place it', async () => {
    mocks.searchSales.mockResolvedValue([
      sale('r1', {
        lines: [],
        returns: [
          {
            sourceOrderId: 'o-old',
            lines: [{ itemType: 'ITEM', grossCents: 400, discountCents: 0 }],
            serviceChargeCents: 0,
            refundByAmountCents: 0,
          },
        ],
      }),
    ]);
    mocks.getSales.mockResolvedValue([sale('o-old', { paymentIds: ['pay-1'] })]);
    mocks.findCharges.mockResolvedValue([{ squarePaymentId: 'pay-1' }]);
    expect(await splitToday()).toEqual({ shop: 0, classes: 0, lessons: -400, other: 0 });
    expect(mocks.getSales).toHaveBeenCalledWith('LOC-1', ['o-old']);
  });

  it('fails when Square does, rather than showing zeros', async () => {
    mocks.searchSales.mockRejectedValue(new Error('Square is down'));
    await expect(run()).rejects.toThrow('Square is down');
  });
});
