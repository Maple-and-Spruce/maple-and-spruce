import { describe, expect, it } from 'vitest';
import {
  buildSalesClassifier,
  buildSalesSummary,
  missingReturnSourceIds,
  salesHistoryStart,
  salesPeriodWindows,
  type SalesClassifierSources,
  type SalesPeriod,
  type SquareSaleLine,
  type SquareSaleOrder,
} from './sales-summary';

/** Wednesday, October 14, 2026, 3:10 PM in Morgantown (EDT). */
const NOW = new Date('2026-10-14T19:10:00.000Z');

const line = (grossCents: number, over: Partial<SquareSaleLine> = {}): SquareSaleLine => ({
  itemType: 'ITEM',
  grossCents,
  discountCents: 0,
  ...over,
});

let nextId = 0;
const order = (at: string, over: Partial<SquareSaleOrder> = {}): SquareSaleOrder => ({
  id: `order-${++nextId}`,
  recognizedAt: new Date(at),
  paymentIds: [],
  lines: [],
  serviceChargeCents: 0,
  returns: [],
  ...over,
});

const NO_SOURCES: SalesClassifierSources = {
  classes: [],
  products: [],
  lessonCatalogObjectIds: [],
  registrations: [],
  lessonCharges: [],
  invoices: [],
  posLessons: [],
};

const summarize = (
  orders: SquareSaleOrder[],
  sources: Partial<SalesClassifierSources> = {},
  returnSources: SquareSaleOrder[] = [],
  now = NOW
) =>
  buildSalesSummary({
    orders,
    returnSources,
    classify: buildSalesClassifier({ ...NO_SOURCES, ...sources }),
    now,
  });

describe('salesPeriodWindows', () => {
  const windows = (period: SalesPeriod, now: string) => {
    const { current, previous } = salesPeriodWindows(period, new Date(now));
    return [current, previous].map((w) => [w.start.toISOString(), w.end.toISOString()]);
  };

  it('compares today with the same weekday last week, up to the same time', () => {
    expect(windows('today', NOW.toISOString())).toEqual([
      ['2026-10-14T04:00:00.000Z', '2026-10-14T19:10:00.001Z'],
      ['2026-10-07T04:00:00.000Z', '2026-10-07T19:10:00.001Z'],
    ]);
  });

  it('compares 7 days, today included, with the 7 before', () => {
    expect(windows('week', NOW.toISOString())).toEqual([
      ['2026-10-08T04:00:00.000Z', '2026-10-14T19:10:00.001Z'],
      ['2026-10-01T04:00:00.000Z', '2026-10-07T19:10:00.001Z'],
    ]);
  });

  it('compares the month so far with the same days of last month', () => {
    expect(windows('month', NOW.toISOString())).toEqual([
      ['2026-10-01T04:00:00.000Z', '2026-10-14T19:10:00.001Z'],
      ['2026-09-01T04:00:00.000Z', '2026-09-14T19:10:00.001Z'],
    ]);
  });

  it('keeps the seconds, so neither side has a longer last minute', () => {
    expect(windows('today', '2026-10-14T19:10:42.500Z')[1][1]).toBe('2026-10-07T19:10:42.501Z');
  });

  it('uses the studio day late in the evening, when it is already tomorrow in UTC', () => {
    // 10:30 PM on the 14th in Morgantown.
    const { current } = salesPeriodWindows('today', new Date('2026-10-15T02:30:00.000Z'));
    expect(current.startDate).toBe('2026-10-14');
  });

  it('holds the clock time, not the hour count, when clocks fall back between', () => {
    // Nov 1, 2026 is 25 hours long. 2 PM EST against 2 PM EDT.
    expect(windows('today', '2026-11-04T19:00:00.000Z')).toEqual([
      ['2026-11-04T05:00:00.000Z', '2026-11-04T19:00:00.001Z'],
      ['2026-10-28T04:00:00.000Z', '2026-10-28T18:00:00.001Z'],
    ]);
  });

  it('starts the month at midnight on each side of the spring change', () => {
    // March 8, 2026 is 23 hours long.
    expect(windows('month', '2026-04-10T16:00:00.000Z')).toEqual([
      ['2026-04-01T04:00:00.000Z', '2026-04-10T16:00:00.001Z'],
      ['2026-03-01T05:00:00.000Z', '2026-03-10T16:00:00.001Z'],
    ]);
  });

  it('includes a sale in the second 1:30 AM on the fall-back night', () => {
    const secondHalfPastOne = '2026-11-01T06:30:00.000Z';
    expect(windows('today', secondHalfPastOne)[0]).toEqual([
      '2026-11-01T04:00:00.000Z',
      '2026-11-01T06:30:00.001Z',
    ]);
  });

  it('compares a day last month never had with all of last month', () => {
    expect(windows('month', '2026-03-30T18:00:00.000Z')[1]).toEqual([
      '2026-02-01T05:00:00.000Z',
      '2026-03-01T05:00:00.000Z',
    ]);
  });

  it('looks back to December from January', () => {
    expect(windows('month', '2027-01-05T17:00:00.000Z')[1]).toEqual([
      '2026-12-01T05:00:00.000Z',
      '2026-12-05T17:00:00.001Z',
    ]);
  });
});

describe('salesHistoryStart', () => {
  it('is the 1st of last month, which reaches past every other period', () => {
    expect(salesHistoryStart(NOW).toISOString()).toBe('2026-09-01T04:00:00.000Z');
    expect(salesHistoryStart(new Date('2026-10-01T16:00:00Z')).toISOString()).toBe(
      '2026-09-01T04:00:00.000Z'
    );
  });
});

describe('what counts as a sale', () => {
  const today = (...orders: SquareSaleOrder[]) => summarize(orders).today.current;

  it('takes discounts out of net but not gross', () => {
    expect(
      today(order('2026-10-14T15:00:00Z', { lines: [line(5000, { discountCents: 1000 })] }))
    ).toEqual({
      grossCents: 5000,
      discountCents: 1000,
      returnCents: 0,
      netCents: 4000,
      transactions: 1,
      averageCents: 4000,
      refundsByAmountCents: 0,
    });
  });

  it('counts service charges as sales', () => {
    const summary = summarize([
      order('2026-10-14T15:00:00Z', { lines: [line(1000)], serviceChargeCents: 200 }),
    ]);
    expect(summary.today.current).toMatchObject({ grossCents: 1200, netCents: 1200 });
    expect(summary.today.split.at(-1)).toEqual({ category: 'other', netCents: 1200 });
  });

  it('takes an itemized return out of net, giving its discount back', () => {
    const totals = today(
      order('2026-10-14T15:00:00Z', { lines: [line(10000)] }),
      order('2026-10-14T16:00:00Z', {
        returns: [
          {
            sourceOrderId: 'older',
            lines: [line(3000, { discountCents: 500 })],
            serviceChargeCents: 0,
            refundByAmountCents: 0,
          },
        ],
      })
    );
    expect(totals).toMatchObject({
      grossCents: 10000,
      returnCents: 3000,
      discountCents: -500,
      netCents: 7500,
      // A return is not a transaction.
      transactions: 1,
      averageCents: 7500,
    });
  });

  it('lists a refund by amount beside net sales, as Square does, not in them', () => {
    const totals = today(
      order('2026-10-14T15:00:00Z', { lines: [line(10000)] }),
      order('2026-10-14T16:00:00Z', {
        returns: [{ lines: [], serviceChargeCents: 0, refundByAmountCents: 4240 }],
      })
    );
    expect(totals).toMatchObject({ netCents: 10000, refundsByAmountCents: 4240 });
  });

  it('leaves out gift cards sold and handed back', () => {
    const totals = today(
      order('2026-10-14T15:00:00Z', { lines: [line(5000, { itemType: 'GIFT_CARD' })] }),
      order('2026-10-14T15:30:00Z', {
        returns: [
          {
            lines: [line(4000, { itemType: 'GIFT_CARD' })],
            serviceChargeCents: 0,
            refundByAmountCents: 0,
          },
        ],
      })
    );
    expect(totals).toMatchObject({ grossCents: 0, netCents: 0, transactions: 0, averageCents: null });
  });

  it('leaves out the hand-made gift certificate item, but not what is sold with it', () => {
    const totals = today(
      order('2026-10-14T15:00:00Z', {
        lines: [line(5000, { name: 'Gift Certificate' }), line(1200, { name: 'Mug' })],
      })
    );
    expect(totals).toMatchObject({ grossCents: 1200, transactions: 1 });
  });

  it('does not count an order that sold nothing', () => {
    expect(today(order('2026-10-14T15:00:00Z')).transactions).toBe(0);
  });

  it('counts an order once when two searches both return it', () => {
    const twice = order('2026-10-14T15:00:00Z', { lines: [line(1000)] });
    expect(today(twice, twice)).toMatchObject({ grossCents: 1000, transactions: 1 });
  });
});

describe('periods', () => {
  it('puts each sale on its studio day and compares like with like', () => {
    const summary = summarize([
      // 11:30 PM on Oct 12 in Morgantown, already the 13th in UTC.
      order('2026-10-13T03:30:00Z', { lines: [line(1000)] }),
      order('2026-09-14T19:10:00Z', { lines: [line(2000)] }),
      // Later that day than now, so not compared.
      order('2026-09-14T19:11:00Z', { lines: [line(4000)] }),
      order('2026-08-31T23:00:00Z', { lines: [line(9000)] }),
    ]);
    const { month } = summary;
    expect(month.current.netCents).toBe(1000);
    expect(month.previous.netCents).toBe(2000);
    expect(month.buckets.find((b) => b.key === '2026-10-12')).toEqual({
      key: '2026-10-12',
      previousKey: '2026-09-12',
      currentNetCents: 1000,
      previousNetCents: 0,
    });
    expect(month.buckets.find((b) => b.key === '2026-10-14')?.previousNetCents).toBe(2000);
  });

  it('gives the month its full width and leaves days to come blank', () => {
    const { buckets } = summarize([]).month;
    expect(buckets).toHaveLength(31);
    expect(buckets[13]).toMatchObject({ currentNetCents: 0, previousNetCents: 0 });
    expect(buckets[14]).toEqual({
      key: '2026-10-15',
      previousKey: null,
      currentNetCents: null,
      previousNetCents: null,
    });
  });

  it('has nothing beside the 31st after a 30-day month', () => {
    const { month } = summarize([], {}, [], new Date('2026-10-31T19:00:00Z'));
    expect(month.previousRange).toEqual({ from: '2026-09-01', to: '2026-09-30' });
    expect(month.buckets[29]).toMatchObject({ previousKey: '2026-09-30', previousNetCents: 0 });
    expect(month.buckets[30]).toMatchObject({ previousKey: null, currentNetCents: 0 });
  });

  it('shows 7 days, each beside the same weekday', () => {
    const { week } = summarize([order('2026-10-02T16:00:00Z', { lines: [line(700)] })]);
    expect(week.buckets).toHaveLength(7);
    expect(week.buckets[1]).toEqual({
      key: '2026-10-09',
      previousKey: '2026-10-02',
      currentNetCents: 0,
      previousNetCents: 700,
    });
    expect(week.range).toEqual({ from: '2026-10-08', to: '2026-10-14' });
  });

  it('breaks today down by studio hour', () => {
    const { buckets } = summarize([
      order('2026-10-14T14:20:00Z', { lines: [line(2400)] }),
      order('2026-10-07T18:59:00Z', { lines: [line(4000)] }),
    ]).today;
    expect(buckets).toHaveLength(24);
    expect(buckets[10].currentNetCents).toBe(2400);
    expect(buckets[14].previousNetCents).toBe(4000);
    expect(buckets[15]).toMatchObject({ currentNetCents: 0 });
    expect(buckets[16]).toMatchObject({ currentNetCents: null, previousNetCents: null });
  });

  it('adds the bars and the split up to net sales', () => {
    const { month } = summarize([
      order('2026-10-02T16:00:00Z', { lines: [line(2500, { discountCents: 300 })] }),
      order('2026-10-09T16:00:00Z', { lines: [line(1999)], serviceChargeCents: 1 }),
      order('2026-10-10T16:00:00Z', {
        returns: [{ lines: [line(500)], serviceChargeCents: 100, refundByAmountCents: 50 }],
      }),
    ]);
    const total = (values: Array<number | null>) => values.reduce<number>((t, v) => t + (v ?? 0), 0);
    expect(month.current.netCents).toBe(3600);
    expect(total(month.buckets.map((b) => b.currentNetCents))).toBe(3600);
    expect(total(month.split.map((s) => s.netCents))).toBe(3600);
  });
});

describe('buildSalesClassifier', () => {
  const classify = buildSalesClassifier({
    classes: [{ squareVariationId: 'var-class' }, {}],
    products: [
      { variants: [{ id: 'v', squareVariationId: 'var-mug' }] },
      { kind: 'service', variants: [{ id: 'v', squareVariationId: 'var-repair' }] },
    ] as unknown as SalesClassifierSources['products'],
    lessonCatalogObjectIds: ['var-lesson'],
    registrations: [
      { id: 'reg-web', source: 'web', squareOrderId: 'o-web', squarePaymentId: 'p-web' },
      { id: 'reg-split', source: 'web', squareGiftCardPaymentId: 'p-gift' },
      { id: 'reg-pos', source: 'pos', squareOrderId: 'o-pos', squarePaymentId: 'p-pos' },
    ],
    lessonCharges: [{ squarePaymentId: 'p-lesson' }, {}],
    invoices: [
      { squareOrderId: 'o-invoice' },
      { paymentRecord: { source: 'square-webhook', squarePaymentId: 'p-invoice', recordedAt: NOW } },
      {
        squareOrderId: 'o-pos-lesson',
        paymentRecord: { source: 'square-pos', squarePaymentId: 'p-pos-lesson', recordedAt: NOW },
      },
    ],
    posLessons: [{ squareOrderId: 'o-pos-lesson', catalogObjectId: 'var-old-lesson' }],
  });
  const place = (
    catalogObjectId: string | undefined,
    over: Partial<SquareSaleOrder> = {},
    lineCount = 1
  ) => {
    const sold = line(100, { catalogObjectId });
    return classify(sold, order('2026-10-14T15:00:00Z', { lines: Array(lineCount).fill(sold), ...over }));
  };

  it.each([
    ['var-class', 'classes'],
    ['var-lesson', 'lessons'],
    ['var-mug', 'shop'],
    // A service item is not shop stock, and nothing says what it was.
    ['var-repair', 'other'],
    ['var-unknown', 'other'],
    [undefined, 'other'],
  ])('places the item %s in %s', (item, category) => {
    expect(place(item)).toBe(category);
  });

  it('places the portal’s own orders by what they were for', () => {
    expect(place(undefined, { referenceId: 'reg-web' })).toBe('classes');
    expect(place(undefined, { id: 'o-web' })).toBe('classes');
    expect(place(undefined, { paymentIds: ['p-gift', 'p-card'] })).toBe('classes');
    expect(place(undefined, { paymentIds: ['p-lesson'] })).toBe('lessons');
    expect(place(undefined, { id: 'o-invoice' })).toBe('lessons');
    expect(place(undefined, { paymentIds: ['p-invoice'] })).toBe('lessons');
  });

  it('judges a register sale line by line', () => {
    expect(place('var-mug', { id: 'o-pos', paymentIds: ['p-pos'] }, 2)).toBe('shop');
    expect(place(undefined, { id: 'o-pos', paymentIds: ['p-pos'] }, 2)).toBe('other');
    expect(place('var-old-lesson', { id: 'o-pos-lesson' }, 2)).toBe('lessons');
    expect(place(undefined, { id: 'o-pos-lesson', paymentIds: ['p-pos-lesson'] }, 2)).toBe('other');
  });

  it('still knows a register class sale once the class has left Square', () => {
    expect(place('var-gone', { id: 'o-pos' })).toBe('classes');
  });

  it('places nothing without an order to go on', () => {
    expect(classify(line(100), undefined)).toBe('other');
    expect(classify(line(100, { catalogObjectId: 'var-mug' }), undefined)).toBe('shop');
  });
});

describe('returns of older sales', () => {
  const returned = order('2026-10-14T15:00:00Z', {
    returns: [
      { sourceOrderId: 'o-old', lines: [line(6000)], serviceChargeCents: 0, refundByAmountCents: 0 },
    ],
  });

  it('asks for the sale only when it is not in the list and an item came back', () => {
    const byAmount = order('2026-10-14T15:00:00Z', {
      returns: [
        { sourceOrderId: 'o-other', lines: [], serviceChargeCents: 0, refundByAmountCents: 100 },
      ],
    });
    expect(missingReturnSourceIds([returned, returned, byAmount])).toEqual(['o-old']);
    expect(
      missingReturnSourceIds([returned, order('2026-10-01T15:00:00Z', { id: 'o-old' })])
    ).toEqual([]);
  });

  it('takes the money out of the part that made the sale, without counting it again', () => {
    const source = order('2026-08-01T15:00:00Z', {
      id: 'o-old',
      referenceId: 'reg-1',
      lines: [line(6000)],
    });
    const { today, month } = summarize(
      [returned],
      { registrations: [{ id: 'reg-1', source: 'web' }] },
      [source]
    );
    expect(today.split.find((s) => s.category === 'classes')?.netCents).toBe(-6000);
    expect(month.current).toMatchObject({ grossCents: 0, netCents: -6000, transactions: 0 });
  });
});
