/**
 * Get Sales
 *
 * Retrieves sales with optional filters.
 * Admin-only function.
 */
import { SaleRepository } from '@maple/firebase/database';
import type {
  GetSalesRequest,
  GetSalesResponse,
} from '@maple/ts/firebase/api-types';

export async function getSales(
  data: GetSalesRequest
): Promise<GetSalesResponse> {
  const sales = await SaleRepository.findAll({
    artistId: data.artistId,
    source: data.source,
    dateFrom: data.from ? new Date(data.from) : undefined,
    dateTo: data.to ? new Date(data.to) : undefined,
  });

  return { sales };
}
