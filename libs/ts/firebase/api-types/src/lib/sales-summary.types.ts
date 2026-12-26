/** Sales summary API types (#235), for the Sales card on the admin Home page. */
import type { SalesSummary } from '@maple/ts/domain';

export type GetSalesSummaryRequest = Record<string, never>;

export interface GetSalesSummaryResponse {
  /** Maple & Spruce's Square account only, not Music Together's. */
  summary: SalesSummary;
  /** When Square was read. */
  asOf: Date;
}
