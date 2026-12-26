/**
 * Square Orders API service
 *
 * Creates orders with line items and tax for class registrations.
 * Orders are created before payment so that tax appears on Square receipts
 * and in Square Dashboard for quarterly sales tax reporting.
 *
 * @see https://developer.squareup.com/docs/orders-api/create-orders
 * @see https://developer.squareup.com/docs/orders-api/pay-for-orders
 */
import { SquareClient, Square } from 'square';
import type {
  SquareSaleLine,
  SquareSaleOrder,
  SquareSaleReturn,
} from '@maple/ts/domain';

/**
 * Line item for a Square order
 */
export interface OrderLineItemInput {
  /** Item name (e.g., class name) */
  name: string;
  /** Quantity as string (Square requires string) */
  quantity: string;
  /** Base price per unit in cents */
  basePriceCents: number;
  /**
   * Square line item type. Omit for an ordinary item. `GIFT_CARD` sells a
   * gift card: the line is untaxed, and its `uid` is what activates the card
   * (#300).
   */
  itemType?: 'ITEM' | 'GIFT_CARD';
}

/**
 * Tax to apply to a Square order
 */
export interface OrderTaxInput {
  /** Tax name (e.g., "WV Sales Tax") */
  name: string;
  /** Tax rate as percentage string (e.g., "6.0") */
  percentage: string;
  /** Tax scope: ORDER applies to all line items */
  scope: 'ORDER' | 'LINE_ITEM';
}

/**
 * Discount to apply to a Square order
 */
export interface OrderDiscountInput {
  /** Discount name */
  name: string;
  /** Discount amount in cents */
  amountCents: number;
  /** Discount scope */
  scope: 'ORDER' | 'LINE_ITEM';
}

/**
 * Input for creating a Square order
 */
export interface CreateOrderInput {
  /** Square location ID */
  locationId: string;
  /** Idempotency key to prevent duplicate orders */
  idempotencyKey: string;
  /** Line items in the order */
  lineItems: OrderLineItemInput[];
  /** Taxes to apply */
  taxes: OrderTaxInput[];
  /** Discounts to apply */
  discounts?: OrderDiscountInput[];
  /** External reference ID (e.g., registration ID) */
  referenceId?: string;
}

/**
 * Result of creating a Square order
 */
export interface CreateOrderResult {
  /** Square order ID */
  orderId: string;
  /** Total amount in cents (including tax) */
  totalCents: number;
  /** Total tax amount in cents */
  taxCents: number;
  /**
   * The order's line items as Square created them, in request order. A gift
   * card is activated against its line's `uid`.
   */
  lineItems: Array<{ uid?: string; name?: string; itemType?: string }>;
}

/**
 * A single line item read back from a Square order.
 */
export interface GetOrderLineItem {
  /** Catalog object (variation) id — maps to a class's `squareVariationId`. */
  catalogObjectId?: string;
  /** Line item name (e.g., class name) */
  name?: string;
  /**
   * Square's line item type: `ITEM`, `CUSTOM_AMOUNT` or `GIFT_CARD`. A
   * `GIFT_CARD` line is the SALE of a gift card (Square holds the balance), so
   * it is never a class, a lesson or a product sale.
   */
  itemType?: string;
  /** Quantity as a number (Square stores it as a string). */
  quantity: number;
  /** Base price per unit in cents, if present on the line item. */
  basePriceCents?: number;
  /** Actual pre-tax, post-discount subtotal for this line, in cents
   * (`grossSalesMoney`). What Square actually charged before tax — the source
   * of truth when a POS discount or price override was applied. */
  grossSalesCents?: number;
  /** Actual tax charged on this line, in cents (`totalTaxMoney`). */
  totalTaxCents?: number;
  /** Actual total the buyer paid for this line incl. tax, in cents
   * (`totalMoney`). */
  totalCents?: number;
}

/**
 * Result of fetching a Square order by ID. A slim projection of the fields
 * the POS class-registration worker needs — enough to dedup against web
 * orders (`referenceId`), resolve the buyer (`customerId`), and map each
 * line item back to a class variation.
 */
export interface GetOrderResult {
  /** Square order ID */
  orderId: string;
  /** External reference set when the order was created (web orders set this
   * to the Firestore registration id; POS orders leave it unset). */
  referenceId?: string;
  /** Square customer id attached to the order, if any. */
  customerId?: string;
  /** Order total in cents (including tax). */
  totalCents: number;
  /** Line items on the order. */
  lineItems: GetOrderLineItem[];
}

/**
 * Input for paying an order with payments that were only authorized.
 */
export interface PayOrderInput {
  orderId: string;
  /** Every payment on the order, each created with `autocomplete: false`. */
  paymentIds: string[];
  idempotencyKey: string;
}

/**
 * Result of paying an order.
 */
export interface PayOrderResult {
  orderId: string;
  /** Square order state, `COMPLETED` once paid. */
  state: string;
}

/** SearchOrders' and BatchRetrieveOrders' own limits. */
const SEARCH_PAGE_SIZE = 500;
const BATCH_GET_SIZE = 100;

/** A page count no real period reaches: a cursor that never ends is a fault. */
const MAX_SALES_PAGES = 200;

function centsOf(money: Square.Money | undefined): number {
  return Number(money?.amount ?? 0);
}

function throwOnErrors(errors: Square.Error_[] | undefined, action: string): void {
  if (!errors || errors.length === 0) return;
  const detail = errors.map((e) => e.detail || e.code || 'Unknown error').join(', ');
  throw new Error(`Square ${action} error: ${detail}`);
}

/** When the money was taken, for an order that is paid in full but still open. */
function paidAt(order: Square.Order): string | undefined {
  if (centsOf(order.netAmountDueMoney) !== 0) return undefined;
  const taken = (order.tenders ?? []).filter(
    (t) => t.cardDetails?.status !== 'FAILED' && t.cardDetails?.status !== 'VOIDED'
  );
  return taken
    .map((t) => t.createdAt)
    .filter((at): at is string => !!at)
    .sort()
    .at(-1);
}

function toSaleReturn(returned: Square.OrderReturn): SquareSaleReturn {
  const lines = returned.returnLineItems ?? [];
  // Square writes a refund of a dollar figure as a custom amount that points at
  // no line of the sale.
  const byAmount = lines.filter(
    (l) => l.itemType === 'CUSTOM_AMOUNT' && !l.sourceLineItemUid
  );
  return {
    sourceOrderId: returned.sourceOrderId ?? undefined,
    lines: lines
      .filter((l) => !byAmount.includes(l))
      .map((l) => ({
        itemType: l.itemType,
        name: l.name ?? undefined,
        catalogObjectId: l.catalogObjectId ?? undefined,
        grossCents: centsOf(l.grossReturnMoney),
        discountCents: centsOf(l.totalDiscountMoney),
      })),
    serviceChargeCents: centsOf(returned.returnAmounts?.serviceChargeMoney),
    refundByAmountCents: byAmount.reduce((t, l) => t + centsOf(l.totalMoney), 0),
  };
}

function toSaleOrder(order: Square.Order): SquareSaleOrder | undefined {
  const recognizedAt = order.closedAt ?? paidAt(order);
  if (!order.id || !recognizedAt) return undefined;
  return {
    id: order.id,
    recognizedAt: new Date(recognizedAt),
    referenceId: order.referenceId ?? undefined,
    paymentIds: (order.tenders ?? [])
      .map((t) => t.paymentId ?? t.id)
      .filter((id): id is string => !!id),
    lines: (order.lineItems ?? []).map(
      (line): SquareSaleLine => ({
        itemType: line.itemType,
        name: line.name ?? undefined,
        catalogObjectId: line.catalogObjectId ?? undefined,
        grossCents: centsOf(line.grossSalesMoney),
        discountCents: centsOf(line.totalDiscountMoney),
      })
    ),
    serviceChargeCents: centsOf(order.totalServiceChargeMoney),
    returns: (order.returns ?? []).map(toSaleReturn),
  };
}

/**
 * Orders service for Square API operations
 */
export class OrdersService {
  constructor(private readonly client: SquareClient) {}

  /**
   * Create an order with line items, taxes, and optional discounts.
   *
   * The order is created in OPEN state. To complete it, pass the orderId
   * to PaymentsService.createPayment().
   */
  async createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
    const response = await this.client.orders.create({
      idempotencyKey: input.idempotencyKey,
      order: {
        locationId: input.locationId,
        referenceId: input.referenceId,
        lineItems: input.lineItems.map((item) => ({
          name: item.name,
          quantity: item.quantity,
          ...(item.itemType ? { itemType: item.itemType } : {}),
          basePriceMoney: {
            amount: BigInt(item.basePriceCents),
            currency: 'USD',
          },
        })),
        taxes: input.taxes.map((tax) => ({
          name: tax.name,
          percentage: tax.percentage,
          scope: tax.scope,
        })),
        discounts: input.discounts?.map((discount) => ({
          name: discount.name,
          amountMoney: {
            amount: BigInt(discount.amountCents),
            currency: 'USD',
          },
          scope: discount.scope,
        })),
      },
    });

    if (response.errors && response.errors.length > 0) {
      const errorMessages = response.errors
        .map((e: Square.Error_) => e.detail || e.code || 'Unknown error')
        .join(', ');
      throw new Error(`Square order error: ${errorMessages}`);
    }

    const order = response.order;
    if (!order || !order.id) {
      throw new Error('Square order failed: no order in response');
    }

    return {
      orderId: order.id,
      totalCents: Number(order.totalMoney?.amount ?? 0),
      taxCents: Number(order.totalTaxMoney?.amount ?? 0),
      lineItems: (order.lineItems ?? []).map((item) => ({
        uid: item.uid ?? undefined,
        name: item.name ?? undefined,
        itemType: item.itemType ?? undefined,
      })),
    };
  }

  /**
   * Complete an order paid by more than one payment (a gift card plus a
   * card). Square completes every listed payment together, so money moves
   * only once all of them are approved.
   *
   * @see https://developer.squareup.com/docs/orders-api/pay-for-orders
   */
  async payOrder(input: PayOrderInput): Promise<PayOrderResult> {
    const response = await this.client.orders.pay({
      orderId: input.orderId,
      idempotencyKey: input.idempotencyKey,
      paymentIds: input.paymentIds,
    });

    if (response.errors && response.errors.length > 0) {
      const errorMessages = response.errors
        .map((e: Square.Error_) => e.detail || e.code || 'Unknown error')
        .join(', ');
      throw new Error(`Square pay order error: ${errorMessages}`);
    }

    const order = response.order;
    if (!order || !order.id) {
      throw new Error('Square pay order failed: no order in response');
    }
    return { orderId: order.id, state: order.state ?? 'UNKNOWN' };
  }

  /**
   * Fetch an order by ID.
   *
   * Used by the POS class-registration worker to read a completed in-person
   * sale: its `referenceId` (for web-order dedup), `customerId` (buyer), and
   * line items (mapped back to classes via `catalogObjectId`).
   */
  async getOrder(orderId: string): Promise<GetOrderResult> {
    const response = await this.client.orders.get({ orderId });

    if (response.errors && response.errors.length > 0) {
      const errorMessages = response.errors
        .map((e: Square.Error_) => e.detail || e.code || 'Unknown error')
        .join(', ');
      throw new Error(`Square get order error: ${errorMessages}`);
    }

    const order = response.order;
    if (!order || !order.id) {
      throw new Error(`Square order not found: ${orderId}`);
    }

    return {
      orderId: order.id,
      referenceId: order.referenceId ?? undefined,
      customerId: order.customerId ?? undefined,
      totalCents: Number(order.totalMoney?.amount ?? 0),
      lineItems: (order.lineItems ?? []).map((item) => ({
        catalogObjectId: item.catalogObjectId ?? undefined,
        name: item.name ?? undefined,
        itemType: item.itemType ?? undefined,
        // Square stores quantity as a string; coerce to a number.
        quantity: Number(item.quantity ?? '1'),
        basePriceCents: item.basePriceMoney?.amount
          ? Number(item.basePriceMoney.amount)
          : undefined,
        grossSalesCents: item.grossSalesMoney?.amount
          ? Number(item.grossSalesMoney.amount)
          : undefined,
        totalTaxCents: item.totalTaxMoney?.amount
          ? Number(item.totalTaxMoney.amount)
          : undefined,
        totalCents: item.totalMoney?.amount
          ? Number(item.totalMoney.amount)
          : undefined,
      })),
    };
  }

  /**
   * Ids of the orders at one location that belong to any of these customers,
   * created in `[since, until]` (#332: finding the cards a customer bought at
   * the register). Reads at most `maxPages` pages of 500, newest first.
   */
  async searchOrderIdsForCustomers(input: {
    locationId: string;
    customerIds: string[];
    since: Date;
    until: Date;
    maxPages?: number;
  }): Promise<Set<string>> {
    const ids = new Set<string>();
    if (input.customerIds.length === 0) return ids;
    let cursor: string | undefined;
    const maxPages = input.maxPages ?? 10;
    for (let pageNo = 0; pageNo < maxPages; pageNo++) {
      const response = await this.client.orders.search({
        locationIds: [input.locationId],
        cursor,
        limit: 500,
        returnEntries: true,
        query: {
          filter: {
            customerFilter: { customerIds: input.customerIds },
            dateTimeFilter: {
              createdAt: {
                startAt: input.since.toISOString(),
                endAt: input.until.toISOString(),
              },
            },
          },
          // Square requires the sort to match a date filter's field.
          sort: { sortField: 'CREATED_AT', sortOrder: 'DESC' },
        },
      });
      if (response.errors && response.errors.length > 0) {
        const detail = response.errors.map((e) => e.detail || e.code).join(', ');
        throw new Error(`Square search orders error: ${detail}`);
      }
      for (const entry of response.orderEntries ?? []) {
        if (entry.orderId) ids.add(entry.orderId);
      }
      for (const order of response.orders ?? []) {
        if (order.id) ids.add(order.id);
      }
      cursor = response.cursor ?? undefined;
      if (!cursor) break;
    }
    return ids;
  }

  /**
   * Every sale and return at one location that Square counts in
   * `[since, until]`, across all pages.
   *
   * Two searches, because "completed" is not the same as "sold". An order made
   * by a hosted checkout link keeps the state OPEN after it is paid, and Square
   * counts it when it was paid. An unpaid order, or one whose card was
   * declined, still owes money and is left out.
   */
  async searchSales(input: {
    locationId: string;
    since: Date;
    until: Date;
  }): Promise<SquareSaleOrder[]> {
    const range = {
      startAt: input.since.toISOString(),
      endAt: input.until.toISOString(),
    };
    const [closed, open] = await Promise.all([
      this.searchAll(input.locationId, {
        filter: {
          stateFilter: { states: ['COMPLETED'] },
          dateTimeFilter: { closedAt: range },
        },
        // Square requires the sort to match a date filter's field.
        sort: { sortField: 'CLOSED_AT', sortOrder: 'ASC' },
      }),
      this.searchAll(input.locationId, {
        filter: {
          stateFilter: { states: ['OPEN'] },
          dateTimeFilter: { createdAt: range },
        },
        sort: { sortField: 'CREATED_AT', sortOrder: 'ASC' },
      }),
    ]);
    // An order that closed between the two searches is in both.
    const byId = new Map<string, SquareSaleOrder>();
    for (const order of [...open, ...closed]) {
      const sale = toSaleOrder(order);
      if (sale) byId.set(sale.id, sale);
    }
    return [...byId.values()];
  }

  /** Particular orders, in the same form. Unknown ids are left out. */
  async getSales(locationId: string, orderIds: string[]): Promise<SquareSaleOrder[]> {
    const sales: SquareSaleOrder[] = [];
    for (let i = 0; i < orderIds.length; i += BATCH_GET_SIZE) {
      const response = await this.client.orders.batchGet({
        locationId,
        orderIds: orderIds.slice(i, i + BATCH_GET_SIZE),
      });
      throwOnErrors(response.errors, 'get orders');
      for (const order of response.orders ?? []) {
        const sale = toSaleOrder(order);
        if (sale) sales.push(sale);
      }
    }
    return sales;
  }

  private async searchAll(
    locationId: string,
    query: Square.SearchOrdersQuery
  ): Promise<Square.Order[]> {
    const orders: Square.Order[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_SALES_PAGES; page++) {
      const response = await this.client.orders.search({
        locationIds: [locationId],
        cursor,
        limit: SEARCH_PAGE_SIZE,
        query,
      });
      throwOnErrors(response.errors, 'search orders');
      orders.push(...(response.orders ?? []));
      cursor = response.cursor ?? undefined;
      if (!cursor) return orders;
    }
    throw new Error('Square search orders error: too many pages');
  }
}
