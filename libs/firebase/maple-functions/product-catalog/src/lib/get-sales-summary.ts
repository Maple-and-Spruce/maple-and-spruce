/**
 * getSalesSummary (#235)
 *
 * Net and gross sales, transactions and the Shop / Classes / Lessons split for
 * the Sales card on Home, read live from Square. What the numbers mean is in
 * `sales-summary.ts` in the domain library.
 *
 * Maple & Spruce's account only: `new Square(secrets, strings)` reads its
 * credentials and nothing here holds Music Together's.
 */
import type { FunctionContext } from '@maple/firebase/functions';
import {
  Square,
  type SquareSecrets,
  type SquareStrings,
} from '@maple/firebase/square';
import {
  ClassRepository,
  InvoiceRepository,
  LessonScheduledChargeRepository,
  PosLessonAttributionRepository,
  PosLessonConfigRepository,
  ProductRepository,
  RegistrationRepository,
} from '@maple/firebase/database';
import {
  buildSalesClassifier,
  buildSalesSummary,
  missingReturnSourceIds,
  salesHistoryStart,
} from '@maple/ts/domain';
import type {
  Registration,
  SalesClassifierSources,
  SquareSaleOrder,
} from '@maple/ts/domain';
import type {
  GetSalesSummaryRequest,
  GetSalesSummaryResponse,
} from '@maple/ts/firebase/api-types';

/** A web order points at its registration, which may be older than the period. */
async function registrationsFor(
  orders: readonly SquareSaleOrder[],
  since: Date
): Promise<Registration[]> {
  const recent = await RegistrationRepository.findCreatedSince(since);
  const known = new Set(recent.map((r) => r.id));
  const older = new Set(
    orders
      // A gift card order's reference is not a registration, and is not counted.
      .filter((o) => o.lines.some((l) => l.itemType !== 'GIFT_CARD'))
      .map((o) => o.referenceId)
      .filter((id): id is string => !!id && !known.has(id))
  );
  const found = await Promise.all(
    [...older].map((id) => RegistrationRepository.findById(id))
  );
  return [...recent, ...found.filter((r): r is Registration => r !== undefined)];
}

/** The records that say what a sale was for. Catalog ones only when a sale has a catalog item. */
async function classifierSources(
  orders: readonly SquareSaleOrder[],
  since: Date
): Promise<SalesClassifierSources> {
  const hasCatalogItems = orders.some((o) =>
    [...o.lines, ...o.returns.flatMap((r) => r.lines)].some((l) => l.catalogObjectId)
  );
  const [registrations, lessonCharges, invoices, catalog] = await Promise.all([
    registrationsFor(orders, since),
    LessonScheduledChargeRepository.findAll({ status: 'paid' }),
    InvoiceRepository.findAll(),
    hasCatalogItems
      ? Promise.all([
          ClassRepository.findAll(),
          ProductRepository.findAll(),
          PosLessonConfigRepository.getLessonCatalogObjectIds(),
          PosLessonAttributionRepository.findAll(),
        ])
      : undefined,
  ]);
  const [classes, products, lessonCatalogObjectIds, posLessons] = catalog ?? [
    [],
    [],
    [],
    [],
  ];
  return {
    registrations,
    lessonCharges,
    invoices,
    classes,
    products,
    lessonCatalogObjectIds,
    posLessons,
  };
}

export async function getSalesSummary(
  _data: GetSalesSummaryRequest,
  _context: FunctionContext,
  secrets: SquareSecrets,
  strings: SquareStrings
): Promise<GetSalesSummaryResponse> {
  const square = new Square(secrets, strings);
  const now = new Date();
  const since = salesHistoryStart(now);

  const orders = await square.ordersService.searchSales({
    locationId: square.locationId,
    since,
    until: now,
  });
  const sourceIds = missingReturnSourceIds(orders);
  const returnSources =
    sourceIds.length > 0
      ? await square.ordersService.getSales(square.locationId, sourceIds)
      : [];

  const classify = buildSalesClassifier(
    await classifierSources([...orders, ...returnSources], since)
  );
  return {
    summary: buildSalesSummary({ orders, returnSources, classify, now }),
    asOf: now,
  };
}
