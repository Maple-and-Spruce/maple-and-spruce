import { describe, expect, it, vi } from 'vitest';

vi.mock('@maple/firebase/database', () => ({}));
vi.mock('@maple/firebase/functions', () => ({
  // Each route records the roles it asked for.
  Functions: {
    endpoint: { requiringRole: (roles: unknown) => ({ asRoute: () => roles }) },
    router: (_api: unknown, routes: unknown) => routes,
  },
  Role: { Admin: 'admin', LessonTeacher: 'lesson-teacher' },
}));

import { invoicesApi } from '@maple/ts/firebase/api-contract';
import { invoices } from './invoices.router';

describe('invoices router', () => {
  it('lets teachers read invoices and record a payment, and nothing else', () => {
    const teachers = ['admin', 'lesson-teacher'];
    expect(invoices).toEqual({
      getInvoices: teachers,
      recordInvoicePayment: teachers,
      createInvoice: 'admin',
      updateInvoice: 'admin',
      deleteInvoice: 'admin',
    });
    expect(Object.keys(invoices).sort()).toEqual(Object.keys(invoicesApi.routes).sort());
  });
});
