/** Pure view model for the Sales card (#235): labels, deltas and bar heights. */
import { SALES_TIME_ZONE } from '@maple/ts/domain';
import type {
  SalesBucket,
  SalesCategory,
  SalesPeriod,
  SalesPeriodSummary,
} from '@maple/ts/domain';

export const SALES_PERIOD_LABELS: Record<SalesPeriod, string> = {
  today: 'Today',
  week: '7 days',
  month: 'This month',
};

const CATEGORY_LABELS: Record<SalesCategory, string> = {
  shop: 'Shop',
  classes: 'Classes',
  lessons: 'Lessons',
  other: 'Other',
};

/** The hours Today always shows. Sales outside them widen the chart. */
const FIRST_HOUR = 9;
const LAST_HOUR = 17;

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const wholeMoney = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

export function formatCents(cents: number): string {
  return money.format(cents / 100);
}

/** A `YYYY-MM-DD` studio day, read as that day wherever the browser is. */
function formatDay(key: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(
    new Date(`${key}T00:00:00Z`)
  );
}

const monthDay = (key: string) => formatDay(key, { month: 'short', day: 'numeric' });
const weekdayMonthDay = (key: string) =>
  formatDay(key, { weekday: 'short', month: 'short', day: 'numeric' });

function rangeLabel({ from, to }: { from: string; to: string }): string {
  return from === to ? weekdayMonthDay(from) : `${monthDay(from)} to ${monthDay(to)}`;
}

/** "2:10 PM", in the studio's time. */
export function formatAsOf(asOf: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: SALES_TIME_ZONE,
  }).format(asOf);
}

/** "9a", "12p". */
function formatHour(hour: number): string {
  return `${hour % 12 === 0 ? 12 : hour % 12}${hour < 12 ? 'a' : 'p'}`;
}

export type DeltaTone = 'up' | 'down' | 'flat';

export interface SalesDelta {
  /** "▲ 12.3%", or a dash when there is nothing to compare with. */
  text: string;
  /** The same for a screen reader. */
  spoken: string;
  tone: DeltaTone;
}

/** Change from the period before. No percentage exists when that was nothing. */
export function salesDelta(current: number | null, previous: number | null): SalesDelta {
  if (current === null || previous === null || previous <= 0) {
    return { text: '–', spoken: 'nothing to compare with', tone: 'flat' };
  }
  const percent = ((current - previous) / previous) * 100;
  const size = `${Math.abs(percent).toFixed(1)}%`;
  if (Math.abs(percent) < 0.05) return { text: '0.0%', spoken: 'no change', tone: 'flat' };
  return percent > 0
    ? { text: `▲ ${size}`, spoken: `up ${size}`, tone: 'up' }
    : { text: `▼ ${size}`, spoken: `down ${size}`, tone: 'down' };
}

/** The next round figure at or above `cents`, so the axis reads $0, $250, $500. */
export function axisTopCents(cents: number): number {
  const dollars = Math.max(cents / 100, 20);
  const power = 10 ** Math.floor(Math.log10(dollars));
  const step = [1, 2, 4, 5, 6, 8, 10].find((s) => s * power >= dollars) ?? 10;
  return step * power * 100;
}

export interface SalesBar {
  key: string;
  /** Under the axis. Blank where labels would collide. */
  axisLabel: string;
  /** Which hour or day this is, in full. */
  name: string;
  previousName: string | null;
  currentText: string | null;
  previousText: string | null;
  /** Height as a percentage of the axis. A day of net returns has no height. */
  currentPercent: number;
  previousPercent: number;
}

export interface SalesView {
  netLabel: string;
  net: string;
  delta: SalesDelta;
  versus: string;
  /** Only when there were any. */
  refundsByAmount: string | null;
  split: Array<{
    category: SalesCategory;
    label: string;
    amount: string;
    percent: number;
  }>;
  tiles: Array<{ label: string; value: string; delta: SalesDelta }>;
  bars: SalesBar[];
  axisTop: string;
  axisMid: string;
  currentRange: string;
  previousRange: string;
  chartLabel: string;
  /** Nothing sold or given back, now or before. */
  empty: boolean;
  emptyMessage: string;
}

function visibleBuckets(summary: SalesPeriodSummary): SalesBucket[] {
  if (summary.period !== 'today') return summary.buckets;
  const active = summary.buckets
    .filter((b) => b.currentNetCents || b.previousNetCents)
    .map((b) => Number(b.key));
  const first = Math.min(FIRST_HOUR, ...active);
  const last = Math.max(LAST_HOUR, ...active);
  return summary.buckets.filter((b) => Number(b.key) >= first && Number(b.key) <= last);
}

function barNames(
  bucket: SalesBucket,
  summary: SalesPeriodSummary
): Pick<SalesBar, 'axisLabel' | 'name' | 'previousName'> {
  if (summary.period === 'today') {
    const hour = formatHour(Number(bucket.key));
    return {
      axisLabel: hour,
      name: `Today, ${hour}`,
      previousName: `${weekdayMonthDay(summary.previousRange.from)}, ${hour}`,
    };
  }
  const day = Number(bucket.key.slice(8));
  let axisLabel = formatDay(bucket.key, { weekday: 'short' });
  if (summary.period === 'month') axisLabel = day % 3 === 1 ? String(day) : '';
  return {
    axisLabel,
    name: weekdayMonthDay(bucket.key),
    previousName: bucket.previousKey ? weekdayMonthDay(bucket.previousKey) : null,
  };
}

function periodWords(summary: SalesPeriodSummary, asOf: Date) {
  const { period, previousRange } = summary;
  switch (period) {
    case 'today':
      return {
        netLabel: 'Net sales today',
        versus: `vs ${weekdayMonthDay(previousRange.from)} by ${formatAsOf(asOf)}`,
        currentRange: 'Today',
        chart: 'Net sales by hour, today',
        emptyMessage: 'No sales today',
      };
    case 'week':
      return {
        netLabel: 'Net sales, last 7 days',
        versus: 'vs the 7 days before',
        currentRange: rangeLabel(summary.range),
        chart: 'Net sales by day, last 7 days',
        emptyMessage: 'No sales in the last 7 days',
      };
    case 'month':
      return {
        netLabel: 'Net sales this month',
        versus: `vs ${rangeLabel(previousRange)}`,
        currentRange: rangeLabel(summary.range),
        chart: 'Net sales by day, this month',
        emptyMessage: 'No sales this month',
      };
  }
}

export function buildSalesView(summary: SalesPeriodSummary, asOf: Date): SalesView {
  const { current, previous } = summary;
  const words = periodWords(summary, asOf);
  const buckets = visibleBuckets(summary);
  const top = axisTopCents(
    Math.max(0, ...buckets.flatMap((b) => [b.currentNetCents ?? 0, b.previousNetCents ?? 0]))
  );
  const height = (cents: number | null) => (Math.max(cents ?? 0, 0) / top) * 100;
  const text = (cents: number | null) => (cents === null ? null : formatCents(cents));

  // "Other" is there to be noticed, so it shows whenever it holds anything.
  const split = summary.split.filter((s) => s.category !== 'other' || s.netCents !== 0);
  const largest = Math.max(1, ...split.map((s) => s.netCents));
  const previousRange = rangeLabel(summary.previousRange);

  return {
    netLabel: words.netLabel,
    net: formatCents(current.netCents),
    delta: salesDelta(current.netCents, previous.netCents),
    versus: words.versus,
    refundsByAmount:
      current.refundsByAmountCents > 0 ? formatCents(current.refundsByAmountCents) : null,
    split: split.map(({ category, netCents }) => ({
      category,
      label: CATEGORY_LABELS[category],
      amount: formatCents(netCents),
      percent: (Math.max(netCents, 0) / largest) * 100,
    })),
    tiles: [
      {
        label: 'Gross sales',
        value: formatCents(current.grossCents),
        delta: salesDelta(current.grossCents, previous.grossCents),
      },
      {
        label: 'Transactions',
        value: String(current.transactions),
        delta: salesDelta(current.transactions, previous.transactions),
      },
      {
        label: 'Average sale',
        value: current.averageCents === null ? '–' : formatCents(current.averageCents),
        delta: salesDelta(current.averageCents, previous.averageCents),
      },
    ],
    bars: buckets.map((bucket) => ({
      key: bucket.key,
      ...barNames(bucket, summary),
      currentText: text(bucket.currentNetCents),
      previousText: text(bucket.previousNetCents),
      currentPercent: height(bucket.currentNetCents),
      previousPercent: height(bucket.previousNetCents),
    })),
    axisTop: wholeMoney.format(top / 100),
    axisMid: wholeMoney.format(top / 200),
    currentRange: words.currentRange,
    previousRange,
    chartLabel: `${words.chart}: ${formatCents(current.netCents)}, against ${formatCents(previous.netCents)} for ${previousRange}`,
    empty: [current, previous].every(
      (t) => t.grossCents === 0 && t.returnCents === 0 && t.refundsByAmountCents === 0
    ),
    emptyMessage: words.emptyMessage,
  };
}
