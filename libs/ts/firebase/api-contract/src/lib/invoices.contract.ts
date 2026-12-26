import type {
  CreateInvoiceRequest,
  CreateInvoiceResponse,
  DeleteInvoiceRequest,
  DeleteInvoiceResponse,
  GetInvoicesRequest,
  GetInvoicesResponse,
  RecordInvoicePaymentRequest,
  RecordInvoicePaymentResponse,
  UpdateInvoiceRequest,
  UpdateInvoiceResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Private-pay lesson invoices, and payments for them taken in person. */
export const invoicesApi = defineApi('invoices', {
  getInvoices: route<GetInvoicesRequest, GetInvoicesResponse>(),
  createInvoice: route<CreateInvoiceRequest, CreateInvoiceResponse>(),
  updateInvoice: route<UpdateInvoiceRequest, UpdateInvoiceResponse>(),
  deleteInvoice: route<DeleteInvoiceRequest, DeleteInvoiceResponse>(),
  recordInvoicePayment: route<
    RecordInvoicePaymentRequest,
    RecordInvoicePaymentResponse
  >(),
});
