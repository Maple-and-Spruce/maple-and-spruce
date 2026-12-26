/**
 * The Home page's Sales card (#235): what the Maple & Spruce Square account
 * took, by period, against the same stretch of the period before.
 *
 * DEFINITIONS, matching Square's own Sales Summary
 * ------------------------------------------------
 * From Square's Reporting API (`Sales.top_line_product_sales`, `Sales.net_sales`)
 * and https://squareup.com/help/us/en/article/5381-sales-reports :
 *
 * - **Gross sales**: items and service charges at full price. Before discounts
 *   and returns. No tax, no tips, no gift card sales.
 * - **Net sales**: gross sales, less discounts, less itemized returns.
 * - **Refunds by amount**: a refund of a dollar figure rather than of an item.
 *   Square leaves these OUT of net sales and lists them on their own, so this
 *   does too. Every refund the portal makes is one of these.
 *
 * Gift cards are not revenue when sold. They count when spent, because a gift
 * card is then only how an ordinary sale was paid.
 *
 * One deliberate difference: the hand-made "Gift certificate" register item
 * (#314) is an ordinary item to Square, so Square counts it as a sale and then
 * counts the card again when it is spent. Here it is treated as the gift card
 * it is.
 *
 * COUNTED ONCE
 * ------------
 * Only orders are read, never payments or invoices. Square gives every payment
 * exactly one order (it makes one for a card-on-file lesson charge sent without
 * one), and an invoice is paid through its order, so nothing appears twice.
 */
import type { Class } from './class';
import { isGiftCertificateLineItem } from './gift-certificate-item';
import type { Invoice } from './invoice';
import type { LessonScheduledCharge } from './lesson-scheduled-charge';
import type { PosLessonAttribution } from './pos-lesson-attribution';
import { isShopStock, squareVariationIdsOf, type Product } from './product';
import type { Registration } from './registration';
import { minutesOfDayInZone, zonedDateKey } from './schedule-format';
import { zonedWallClockToInstant } from './student-lesson-schedule';
import { addDaysToDateKey } from './work-shift';

// ---------------------------------------------------------------------------
// What a Square order says
// ---------------------------------------------------------------------------

export interface SquareSaleLine {
  /** `ITEM`, `CUSTOM_AMOUNT` or `GIFT_CARD`. */
  itemType?: string;
  name?: string;
  /** The Square variation, when the line came from the catalog. */
  catalogObjectId?: string;
  /** Full price before discounts, without tax. */
  grossCents: number;
  discountCents: number;
}

export interface SquareSaleReturn {
  /** The order the returned things were bought on. */
  sourceOrderId?: string;
  /** Itemized returns only. */
  lines: SquareSaleLine[];
  serviceChargeCents: number;
  /** Refunds of a dollar figure, not tied to an item. */
  refundByAmountCents: number;
}

/** One finished order: a sale, a return, or both (an exchange). */
export interface SquareSaleOrder {
  id: string;
  /** When Square counts it: when the order closed, or was paid if it stays open. */
  recognizedAt: Date;
  /** Ours, set on web orders: the registration id. */
  referenceId?: string;
  paymentIds: string[];
  lines: SquareSaleLine[];
  serviceChargeCents: number;
  returns: SquareSaleReturn[];
}

// ---------------------------------------------------------------------------
// Which part of the business a sale belongs to
// ---------------------------------------------------------------------------

/** `other`: a sale nothing on record places. Shown as such, never guessed. */
export type SalesCategory = 'shop' | 'classes' | 'lessons' | 'other';

export const SALES_CATEGORIES: readonly SalesCategory[] = [
  'shop',
  'classes',
  'lessons',
  'other',
];

export interface SalesClassifierSources {
  classes: ReadonlyArray<Pick<Class, 'squareVariationId'>>;
  products: ReadonlyArray<Pick<Product, 'kind' | 'variants'>>;
  /** Register items set up as lessons (Settings for POS lessons). */
  lessonCatalogObjectIds: readonly string[];
  registrations: ReadonlyArray<
    Pick<
      Registration,
      'id' | 'source' | 'squareOrderId' | 'squarePaymentId' | 'squareGiftCardPaymentId'
    >
  >;
  lessonCharges: ReadonlyArray<Pick<LessonScheduledCharge, 'squarePaymentId'>>;
  invoices: ReadonlyArray<Pick<Invoice, 'squareOrderId' | 'paymentRecord'>>;
  posLessons: ReadonlyArray<
    Pick<PosLessonAttribution, 'squareOrderId' | 'catalogObjectId'>
  >;
}

type OrderIdentity = Pick<
  SquareSaleOrder,
  'id' | 'referenceId' | 'paymentIds' | 'lines'
>;

export type SalesClassifier = (
  line: SquareSaleLine,
  order: OrderIdentity | undefined
) => SalesCategory;

const present = (value: string | undefined | null): value is string => !!value;

/**
 * Decides a line's category from our own records only.
 *
 * The item comes first, since a register sale can mix a class with a mug. Then
 * the order: the portal's own orders carry no catalog item, but we know which
 * registration, lesson charge or lesson invoice each one was for.
 *
 * Everything else is `other`: an amount typed at the register, a Craft Club
 * payment, a repair. `isShopStock` keeps service items out of Shop.
 */
export function buildSalesClassifier(
  sources: SalesClassifierSources
): SalesClassifier {
  const classItems = new Set(
    sources.classes.map((c) => c.squareVariationId).filter(present)
  );
  const lessonItems = new Set(sources.lessonCatalogObjectIds);
  const shopItems = new Set(
    sources.products
      .filter(isShopStock)
      .flatMap((p) => squareVariationIdsOf(p.variants))
  );
  const lessonLines = new Set(
    sources.posLessons.map((p) => `${p.squareOrderId}:${p.catalogObjectId}`)
  );

  // A register sale can hold other things too, so only an online registration
  // speaks for its whole order.
  const online = sources.registrations.filter((r) => r.source !== 'pos');
  const registrationIds = new Set(online.map((r) => r.id));
  const classOrders = new Set(online.map((r) => r.squareOrderId).filter(present));
  const classPayments = new Set(
    online
      .flatMap((r) => [r.squarePaymentId, r.squareGiftCardPaymentId])
      .filter(present)
  );
  const registerClassOrders = new Set(
    sources.registrations
      .filter((r) => r.source === 'pos')
      .map((r) => r.squareOrderId)
      .filter(present)
  );

  // The same for an invoice settled at the register.
  const invoices = sources.invoices.filter(
    (i) => i.paymentRecord?.source !== 'square-pos'
  );
  const lessonOrders = new Set(invoices.map((i) => i.squareOrderId).filter(present));
  const lessonPayments = new Set(
    [
      ...sources.lessonCharges.map((c) => c.squarePaymentId),
      ...invoices.map((i) => i.paymentRecord?.squarePaymentId),
    ].filter(present)
  );

  return (line, order) => {
    const item = line.catalogObjectId;
    if (item) {
      if (classItems.has(item)) return 'classes';
      if (lessonItems.has(item)) return 'lessons';
      if (order && lessonLines.has(`${order.id}:${item}`)) return 'lessons';
      if (shopItems.has(item)) return 'shop';
    }
    if (!order) return 'other';
    if (
      classOrders.has(order.id) ||
      (order.referenceId && registrationIds.has(order.referenceId)) ||
      order.paymentIds.some((id) => classPayments.has(id))
    ) {
      return 'classes';
    }
    if (
      lessonOrders.has(order.id) ||
      order.paymentIds.some((id) => lessonPayments.has(id))
    ) {
      return 'lessons';
    }
    // A cancelled class drops its Square item. The registration its register
    // sale made still says what the only line on that order was.
    if (order.lines.length === 1 && registerClassOrders.has(order.id)) {
      return 'classes';
    }
    return 'other';
  };
}

// ---------------------------------------------------------------------------
// Periods
// ---------------------------------------------------------------------------

export type SalesPeriod = 'today' | 'week' | 'month';

export const SALES_PERIODS: readonly SalesPeriod[] = ['today', 'week', 'month'];

export const SALES_TIME_ZONE = 'America/New_York';

/** From `start` up to but not including `end`. */
export interface SalesWindow {
  start: Date;
  end: Date;
  /** First and last studio day in it, `YYYY-MM-DD`. */
  startDate: string;
  endDate: string;
}

interface SalesPeriodWindows {
  current: SalesWindow;
  previous: SalesWindow;
}

function dayStart(dateKey: string): Date {
  return atWallClock(dateKey, 0);
}

function atWallClock(dateKey: string, minutes: number): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return zonedWallClockToInstant(y, m, d, minutes, SALES_TIME_ZONE);
}

function daysInMonth(dateKey: string): number {
  const [y, m] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function monthDay(monthStart: string, day: number): string {
  return `${monthStart.slice(0, 8)}${String(day).padStart(2, '0')}`;
}

/**
 * The period so far, and the same stretch of the one before.
 *
 * Both stop at the same studio clock time, so 2 PM today is compared with 2 PM
 * then, not with a full day. Today looks back to the same weekday, 7 days looks
 * back 7, and a month looks at the same days of last month. A day last month
 * did not have (the 31st) compares with all of last month.
 */
export function salesPeriodWindows(
  period: SalesPeriod,
  now: Date
): SalesPeriodWindows {
  const today = zonedDateKey(now, SALES_TIME_ZONE);
  const minutes = minutesOfDayInZone(now, SALES_TIME_ZONE);
  const intoMinute = now.getTime() % 60_000;

  const window = (startDate: string, endDate: string): SalesWindow => ({
    start: dayStart(startDate),
    end: new Date(atWallClock(endDate, minutes).getTime() + intoMinute + 1),
    startDate,
    endDate,
  });
  // `now` itself, not its clock time: 1:30 AM happens twice when clocks go back.
  const upToNow = (startDate: string): SalesWindow => ({
    ...window(startDate, today),
    end: new Date(now.getTime() + 1),
  });

  if (period === 'today') {
    const then = addDaysToDateKey(today, -7);
    return { current: upToNow(today), previous: window(then, then) };
  }
  if (period === 'week') {
    return {
      current: upToNow(addDaysToDateKey(today, -6)),
      previous: window(addDaysToDateKey(today, -13), addDaysToDateKey(today, -7)),
    };
  }
  const monthStart = monthDay(today, 1);
  const previousEnd = addDaysToDateKey(monthStart, -1);
  const previousStart = monthDay(previousEnd, 1);
  const day = Number(today.slice(8));
  if (day > daysInMonth(previousStart)) {
    return {
      current: upToNow(monthStart),
      previous: {
        start: dayStart(previousStart),
        end: dayStart(monthStart),
        startDate: previousStart,
        endDate: previousEnd,
      },
    };
  }
  return {
    current: upToNow(monthStart),
    previous: window(previousStart, monthDay(previousStart, day)),
  };
}

/** The earliest moment any period on the card needs. */
export function salesHistoryStart(now: Date): Date {
  return new Date(
    Math.min(
      ...SALES_PERIODS.map((p) => salesPeriodWindows(p, now).previous.start.getTime())
    )
  );
}

// ---------------------------------------------------------------------------
// Adding it up
// ---------------------------------------------------------------------------

export interface SalesTotals {
  grossCents: number;
  /** Less any discount given back on a return. */
  discountCents: number;
  /** Itemized returns at full price. */
  returnCents: number;
  /** `gross - discounts - returns`. */
  netCents: number;
  /** Orders that sold something. A return or a gift card on its own is not one. */
  transactions: number;
  /** Net sales per transaction. Null when there were none. */
  averageCents: number | null;
  /** Not taken out of net sales. See the note at the top of this file. */
  refundsByAmountCents: number;
}

/** One pair of bars. Null means the time has not come, or did not exist. */
export interface SalesBucket {
  /** `YYYY-MM-DD`, or the hour of the day (`0` to `23`) for today. */
  key: string;
  previousKey: string | null;
  currentNetCents: number | null;
  previousNetCents: number | null;
}

export interface SalesPeriodSummary {
  period: SalesPeriod;
  current: SalesTotals;
  previous: SalesTotals;
  range: { from: string; to: string };
  previousRange: { from: string; to: string };
  /** Hours for today, days otherwise. */
  buckets: SalesBucket[];
  /** Current net sales, every category, in `SALES_CATEGORIES` order. */
  split: Array<{ category: SalesCategory; netCents: number }>;
}

export type SalesSummary = Record<SalesPeriod, SalesPeriodSummary>;

/** An order reduced to what the totals need. */
interface ScoredOrder {
  at: number;
  grossCents: number;
  discountCents: number;
  returnCents: number;
  refundsByAmountCents: number;
  netByCategory: Record<SalesCategory, number>;
  netCents: number;
}

/** A gift card being sold, or its sale undone. Its money is owed, not earned. */
function isGiftCardLine(line: SquareSaleLine): boolean {
  return line.itemType === 'GIFT_CARD' || isGiftCertificateLineItem(line);
}

/** Orders whose returns point at a sale outside the list, which must be fetched to place them. */
export function missingReturnSourceIds(
  orders: readonly SquareSaleOrder[]
): string[] {
  const known = new Set(orders.map((o) => o.id));
  return [
    ...new Set(
      orders
        .flatMap((o) => o.returns)
        .filter((r) => r.lines.length > 0)
        .map((r) => r.sourceOrderId)
        .filter(present)
        .filter((id) => !known.has(id))
    ),
  ];
}

function scoreOrder(
  order: SquareSaleOrder,
  classify: SalesClassifier,
  orderById: ReadonlyMap<string, OrderIdentity>
): ScoredOrder {
  const score: ScoredOrder = {
    at: order.recognizedAt.getTime(),
    grossCents: 0,
    discountCents: 0,
    returnCents: 0,
    refundsByAmountCents: 0,
    netByCategory: { shop: 0, classes: 0, lessons: 0, other: 0 },
    netCents: 0,
  };

  for (const line of order.lines) {
    if (isGiftCardLine(line)) continue;
    score.grossCents += line.grossCents;
    score.discountCents += line.discountCents;
    score.netByCategory[classify(line, order)] += line.grossCents - line.discountCents;
  }
  score.grossCents += order.serviceChargeCents;
  score.netByCategory.other += order.serviceChargeCents;

  for (const returned of order.returns) {
    const source = returned.sourceOrderId
      ? orderById.get(returned.sourceOrderId)
      : undefined;
    for (const line of returned.lines) {
      if (isGiftCardLine(line)) continue;
      score.returnCents += line.grossCents;
      score.discountCents -= line.discountCents;
      score.netByCategory[classify(line, source)] -= line.grossCents - line.discountCents;
    }
    score.returnCents += returned.serviceChargeCents;
    score.netByCategory.other -= returned.serviceChargeCents;
    score.refundsByAmountCents += returned.refundByAmountCents;
  }

  score.netCents = score.grossCents - score.discountCents - score.returnCents;
  return score;
}

const sum = (orders: readonly ScoredOrder[], of: (o: ScoredOrder) => number): number =>
  orders.reduce((total, o) => total + of(o), 0);

function totalsOf(orders: readonly ScoredOrder[]): SalesTotals {
  const netCents = sum(orders, (o) => o.netCents);
  const transactions = orders.filter((o) => o.grossCents !== 0).length;
  return {
    grossCents: sum(orders, (o) => o.grossCents),
    discountCents: sum(orders, (o) => o.discountCents),
    returnCents: sum(orders, (o) => o.returnCents),
    netCents,
    transactions,
    averageCents: transactions > 0 ? Math.round(netCents / transactions) : null,
    refundsByAmountCents: sum(orders, (o) => o.refundsByAmountCents),
  };
}

function within(orders: readonly ScoredOrder[], window: SalesWindow): ScoredOrder[] {
  const [start, end] = [window.start.getTime(), window.end.getTime()];
  return orders.filter((o) => o.at >= start && o.at < end);
}

function netBy(
  orders: readonly ScoredOrder[],
  keyOf: (at: Date) => string
): Map<string, number> {
  const net = new Map<string, number>();
  for (const order of orders) {
    const key = keyOf(new Date(order.at));
    net.set(key, (net.get(key) ?? 0) + order.netCents);
  }
  return net;
}

const HOURS = Array.from({ length: 24 }, (_, hour) => String(hour));

function hourKey(at: Date): string {
  return String(Math.floor(minutesOfDayInZone(at, SALES_TIME_ZONE) / 60));
}

function bucketsFor(
  period: SalesPeriod,
  windows: SalesPeriodWindows,
  current: readonly ScoredOrder[],
  previous: readonly ScoredOrder[],
  now: Date
): SalesBucket[] {
  const keyOf =
    period === 'today' ? hourKey : (at: Date) => zonedDateKey(at, SALES_TIME_ZONE);
  const currentNet = netBy(current, keyOf);
  const previousNet = netBy(previous, keyOf);

  if (period === 'today') {
    const thisHour = Number(hourKey(now));
    return HOURS.map((key) => {
      const reached = Number(key) <= thisHour;
      return {
        key,
        previousKey: key,
        currentNetCents: reached ? (currentNet.get(key) ?? 0) : null,
        previousNetCents: reached ? (previousNet.get(key) ?? 0) : null,
      };
    });
  }

  const { startDate, endDate } = windows.current;
  // The whole month keeps its width from the 1st on; days to come stay blank.
  const count = period === 'week' ? 7 : daysInMonth(startDate);
  return Array.from({ length: count }, (_, i) => {
    const key = addDaysToDateKey(startDate, i);
    const then = addDaysToDateKey(windows.previous.startDate, i);
    const compared = then <= windows.previous.endDate;
    return {
      key,
      previousKey: compared ? then : null,
      currentNetCents: key <= endDate ? (currentNet.get(key) ?? 0) : null,
      previousNetCents: compared ? (previousNet.get(then) ?? 0) : null,
    };
  });
}

/**
 * Every period on the card, from one list of orders reaching back to
 * `salesHistoryStart(now)`. `returnSources` are older sales that a return in
 * the list refers to: they place the return and are not themselves counted.
 */
export function buildSalesSummary(input: {
  orders: readonly SquareSaleOrder[];
  returnSources?: readonly SquareSaleOrder[];
  classify: SalesClassifier;
  now: Date;
}): SalesSummary {
  const { now, classify } = input;
  // Two searches can both return an order that finished in between.
  const orders = new Map(input.orders.map((o) => [o.id, o]));
  const known = new Map<string, OrderIdentity>([
    ...(input.returnSources ?? []).map((o) => [o.id, o] as const),
    ...orders,
  ]);
  const scored = [...orders.values()].map((o) => scoreOrder(o, classify, known));

  const summarize = (period: SalesPeriod): SalesPeriodSummary => {
    const windows = salesPeriodWindows(period, now);
    const current = within(scored, windows.current);
    const previous = within(scored, windows.previous);
    return {
      period,
      current: totalsOf(current),
      previous: totalsOf(previous),
      range: { from: windows.current.startDate, to: windows.current.endDate },
      previousRange: { from: windows.previous.startDate, to: windows.previous.endDate },
      buckets: bucketsFor(period, windows, current, previous, now),
      split: SALES_CATEGORIES.map((category) => ({
        category,
        netCents: sum(current, (o) => o.netByCategory[category]),
      })),
    };
  };

  return {
    today: summarize('today'),
    week: summarize('week'),
    month: summarize('month'),
  };
}
