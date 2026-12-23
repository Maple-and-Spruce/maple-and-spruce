/**
 * Get Invoices
 *
 * Lists private-pay invoices, filterable by studentId or status. Ordered
 * newest-created first.
 */
import { InvoiceRepository } from '@maple/firebase/database';
import type {
  GetInvoicesRequest,
  GetInvoicesResponse,
} from '@maple/ts/firebase/api-types';

export async function getInvoices(
  data: GetInvoicesRequest
): Promise<GetInvoicesResponse> {
  const invoices = await InvoiceRepository.findAll({
    studentId: data.studentId,
    status: data.status,
  });

  return { invoices };
}
