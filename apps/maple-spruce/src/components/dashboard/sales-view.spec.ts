import { describe, expect, it } from 'vitest';
import { buildSalesSummary, type SquareSaleOrder } from '@maple/ts/domain';
import { fixtureNoSales, fixtureSales } from './dashboard-fixtures';
import { axisTopCents, buildSalesView, formatAsOf, salesDelta } from './sales-view';

const { summary, asOf } = fixtureSales;

describe('salesDelta', () => {
  it.each([
    [150, 100, '▲ 50.0%', 'up'],
    [88.1, 100, '▼ 11.9%', 'down'],
    [100, 100, '0.0%', 'flat'],
    [0, 100, '▼ 100.0%', 'down'],
  ])('%s against %s', (now, before, text, tone) => {
    expect(salesDelta(now, before)).toMatchObject({ text, tone });
  });

  it('gives no percentage of nothing, or of a net loss', () => {
    for (const before of [0, -500, null]) {
      expect(salesDelta(100, before).tone).toBe('flat');
      expect(salesDelta(100, before).text).toBe('–');
    }
    expect(salesDelta(null, 100).text).toBe('–');
  });
});

describe('axisTopCents', () => {
  it.each([
    [0, 2000],
    [1950, 2000],
    [54_000, 60_000],
    [60_000, 60_000],
    [61_000, 80_000],
    [99_000, 100_000],
    [100_100, 200_000],
  ])('%i cents tops out at %i', (cents, top) => expect(axisTopCents(cents)).toBe(top));
});

describe('formatAsOf', () => {
  it('reads in studio time', () => expect(formatAsOf(asOf)).toBe('3:10 PM'));
});

describe('buildSalesView', () => {
  it('names the period and what it is compared with', () => {
    expect(buildSalesView(summary.month, asOf)).toMatchObject({
      netLabel: 'Net sales this month',
      versus: 'vs Sep 1 to Sep 14',
      currentRange: 'Oct 1 to Oct 14',
      previousRange: 'Sep 1 to Sep 14',
    });
    expect(buildSalesView(summary.week, asOf)).toMatchObject({
      currentRange: 'Oct 8 to Oct 14',
      previousRange: 'Oct 1 to Oct 7',
    });
    expect(buildSalesView(summary.today, asOf)).toMatchObject({
      versus: 'vs Wed, Oct 7 by 3:10 PM',
      currentRange: 'Today',
      previousRange: 'Wed, Oct 7',
    });
  });

  it('labels a third of the days of a month, every weekday, every hour', () => {
    const labels = (period: 'today' | 'week' | 'month') =>
      buildSalesView(summary[period], asOf).bars.map((b) => b.axisLabel);
    expect(labels('month').filter(Boolean)).toEqual([
      '1', '4', '7', '10', '13', '16', '19', '22', '25', '28', '31',
    ]);
    expect(labels('week')).toEqual(['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed']);
    expect(labels('today')).toEqual(['9a', '10a', '11a', '12p', '1p', '2p', '3p', '4p', '5p']);
  });

  const withSale = (at: string, over: Partial<SquareSaleOrder> = {}, now = asOf) =>
    buildSalesSummary({
      orders: [
        {
          id: 'o1',
          recognizedAt: new Date(at),
          paymentIds: [],
          lines: [{ grossCents: 1000, discountCents: 0 }],
          serviceChargeCents: 0,
          returns: [],
          ...over,
        },
      ],
      classify: () => 'other',
      now,
    });

  it('widens today to reach a sale outside the usual hours', () => {
    // 7:15 AM and 9:40 PM in the studio.
    const early = buildSalesView(withSale('2026-10-14T11:15:00Z').today, asOf);
    expect(early.bars[0].axisLabel).toBe('7a');
    const tenPm = new Date('2026-10-15T02:00:00Z');
    const late = buildSalesView(withSale('2026-10-15T01:40:00Z', {}, tenPm).today, tenPm);
    expect(late.bars.at(-1)?.axisLabel).toBe('9p');
  });

  it('shows Other only when it holds something', () => {
    const categories = (view: ReturnType<typeof buildSalesView>) => view.split.map((s) => s.category);
    expect(categories(buildSalesView(summary.month, asOf))).toContain('other');
    expect(categories(buildSalesView(summary.today, asOf))).toEqual(['shop', 'classes', 'lessons']);
  });

  it('draws no bar below the axis for a day of returns, but says the figure', () => {
    const view = buildSalesView(
      withSale('2026-10-14T15:00:00Z', {
        lines: [],
        returns: [
          {
            lines: [{ grossCents: 4000, discountCents: 0 }],
            serviceChargeCents: 0,
            refundByAmountCents: 0,
          },
        ],
      }).week,
      asOf
    );
    expect(view.bars.at(-1)).toMatchObject({ currentPercent: 0, currentText: '-$40.00' });
    expect(view.split.find((s) => s.category === 'other')).toMatchObject({
      percent: 0,
      amount: '-$40.00',
    });
    expect(view.empty).toBe(false);
  });

  it('is empty only when neither period had anything', () => {
    expect(buildSalesView(fixtureNoSales.summary.month, asOf).empty).toBe(true);
    // Sold last week only: a zero with something to compare is not empty.
    const lastWeek = buildSalesView(withSale('2026-10-07T15:00:00Z').today, asOf);
    expect(lastWeek).toMatchObject({ empty: false, net: '$0.00' });
    expect(lastWeek.tiles.find((t) => t.label === 'Average sale')?.value).toBe('–');
  });

  it('mentions refunds by amount only when there were some', () => {
    expect(buildSalesView(summary.month, asOf).refundsByAmount).toBe('$68.90');
    expect(buildSalesView(summary.today, asOf).refundsByAmount).toBeNull();
  });
});
