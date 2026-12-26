'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Invoice,
  CreateInvoiceInput,
  ManualInvoicePaymentSource,
  UpdateInvoiceInput,
} from '@maple/ts/domain';
import { createClient, invoicesApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useConfirmedRequestState } from './use-request-state';

const api = createClient(invoicesApi, callRoute);

export interface UseInvoicesOptions {
  /** Scope the list to a single student. */
  studentId?: string;
}

const INVOICES_KEY = ['invoices'];

/**
 * Hook for managing private-pay music lesson invoices. Hope Scholarship
 * students must NOT flow through this hook — the cloud function rejects
 * them server-side (legacy #282). UI callers should use the
 * `student.isHopeScholarship` flag to hide invoice actions.
 *
 * Confirmed, never remembered: it says who has paid. A saved invoice on screen
 * is always the server's reply.
 */
export function useInvoices({ studentId }: UseInvoicesOptions = {}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...INVOICES_KEY, { studentId }],
    queryFn: async () => (await api.getInvoices({ studentId })).invoices,
    // Families pay from Square's email.
    staleTime: 0,
  });

  const writes = useMemo(() => {
    const key = [...INVOICES_KEY, { studentId }];
    const change = async (edit: (invoices: Invoice[]) => Invoice[]): Promise<void> => {
      // An older load still on its way must not undo this.
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<Invoice[]>(key, (invoices) => invoices && edit(invoices));
    };
    const saved = async ({ invoice }: { invoice: Invoice }): Promise<Invoice> => {
      await change((invoices) =>
        invoices.some((i) => i.id === invoice.id)
          ? invoices.map((i) => (i.id === invoice.id ? invoice : i))
          : [invoice, ...invoices] // newest first, as the server sends them
      );
      return invoice;
    };

    return {
      /** Reloads the list; resolves when it has. */
      fetchInvoices: () => queryClient.invalidateQueries({ queryKey: key }),
      createInvoice: async (input: CreateInvoiceInput): Promise<Invoice> =>
        saved(await api.createInvoice(input)),
      updateInvoice: async (input: UpdateInvoiceInput): Promise<Invoice> =>
        saved(await api.updateInvoice(input)),
      recordPayment: async (input: {
        id: string;
        source: ManualInvoicePaymentSource;
        note?: string;
      }): Promise<Invoice> =>
        saved(await api.recordInvoicePayment(input)),
      deleteInvoice: async (id: string): Promise<void> => {
        await api.deleteInvoice({ id });
        await change((invoices) => invoices.filter((i) => i.id !== id));
      },
    };
  }, [queryClient, studentId]);

  return {
    invoicesState: useConfirmedRequestState(query, 'Failed to fetch invoices'),
    ...writes,
  };
}
