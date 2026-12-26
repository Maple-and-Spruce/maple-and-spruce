import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Invoice, InvoiceStatus } from '@maple/ts/domain';

type Row = Record<string, unknown>;

/** Just enough of Firestore: two collections, queried by student, in a transaction. */
const fake = vi.hoisted(() => {
  const rows: Record<string, Map<string, Row>> = {};
  const inTransaction = { writes: 0 };
  let next = 0;
  const table = (name: string) => (rows[name] ??= new Map());
  const snapshot = (id: string, data?: Row) => ({ id, exists: !!data, data: () => data });
  const ref = (name: string, id: string) => ({
    id,
    get: async () => snapshot(id, table(name).get(id)),
    set: async (data: Row) => void table(name).set(id, data),
    update: async (data: Row) => void table(name).set(id, { ...table(name).get(id), ...data }),
  });
  const db = {
    collection: (name: string) => ({
      doc: (id = `new-${next++}`) => ref(name, id),
      where: (field: string, _op: string, value: unknown) => ({
        get: async () => ({
          docs: [...table(name)]
            .filter(([, data]) => data[field] === value)
            .map(([id, data]) => snapshot(id, data)),
        }),
      }),
    }),
    runTransaction: async (run: (tx: unknown) => Promise<unknown>) =>
      run({
        get: (query: { get: () => unknown }) => query.get(),
        create: (doc: ReturnType<typeof ref>, data: Row) => {
          inTransaction.writes++;
          void doc.set(data);
        },
        update: (doc: ReturnType<typeof ref>, data: Row) => {
          inTransaction.writes++;
          void doc.update(data);
        },
      }),
  };
  return { rows, table, db, inTransaction };
});
vi.mock('./utilities/database.config', () => ({
  db: fake.db,
  getDb: () => fake.db,
  toDate: (value: unknown) => value as Date,
}));

import { InvoiceRepository, LessonsAlreadyBilledError } from './invoice.repository';

const lines = (...ids: string[]) =>
  ids.map((lessonId) => ({
    id: `line-${lessonId}`, description: 'Lesson', lessonId, quantity: 1, unitAmountCents: 4500, subtotalCents: 4500,
  }));
const bill = (status: InvoiceStatus, ...ids: string[]) =>
  InvoiceRepository.create({ studentId: 's-1', status, lineItems: lines(...ids) } as never);
const stored = async (id: string) => (await InvoiceRepository.findById(id)) as Invoice;
const seed = (id: string, status: InvoiceStatus, studentId: string, ...ids: string[]) =>
  fake.table('invoices').set(id, { studentId, status, lineItems: lines(...ids), totalCents: 4500 });
const charge = (status: string, lessonId: string) =>
  fake.table('lessonScheduledCharges').set('chg', { studentId: 's-1', status, lessonIds: [lessonId] });

beforeEach(() => {
  for (const name of Object.keys(fake.rows)) fake.rows[name].clear();
  fake.inTransaction.writes = 0;
});

describe('creating an invoice', () => {
  it('is refused when a lesson is on another live invoice, and nothing is written', async () => {
    await bill('sent', 'a', 'b');
    await expect(bill('sent', 'b', 'c')).rejects.toBeInstanceOf(LessonsAlreadyBilledError);
    await expect(bill('draft', 'a')).rejects.toThrow(/already charged or invoiced/);
    expect(fake.table('invoices').size).toBe(1);
  });

  it('checks and writes in one transaction', async () => {
    await bill('sent', 'a');
    expect(fake.inTransaction.writes).toBe(1);
  });

  it('is allowed once the earlier invoice is void, or for other students and lessons', async () => {
    seed('void', 'void', 's-1', 'a');
    seed('other', 'sent', 's-2', 'b');
    await bill('sent', 'a', 'b');
    await bill('sent', 'c');
    expect(fake.table('invoices').size).toBe(4);
  });

  it('is refused while a charge could still take the money', async () => {
    charge('failed', 'a');
    await expect(bill('sent', 'a')).rejects.toThrow(LessonsAlreadyBilledError);
  });

  it('can collect on a written-off charge, but not record it as already paid', async () => {
    charge('cancelled', 'a');
    await expect(bill('paid', 'a')).rejects.toThrow(LessonsAlreadyBilledError);
    await expect(bill('sent', 'a')).resolves.toMatchObject({ status: 'sent' });
  });

  it('without lessons, such as a recital fee, is never a clash', async () => {
    const fee = () =>
      InvoiceRepository.create({
        studentId: 's-1',
        status: 'sent',
        lineItems: [{ id: 'l', description: 'Fee', quantity: 1, unitAmountCents: 1000, subtotalCents: 1000 }],
      } as never);
    await fee();
    await fee();
    expect(fake.table('invoices').size).toBe(2);
  });
});

describe('changing an invoice', () => {
  it('cannot add a lesson that is billed elsewhere, but can keep its own', async () => {
    seed('one', 'sent', 's-1', 'a');
    seed('two', 'sent', 's-1', 'b');
    const two = await stored('two');
    await expect(
      InvoiceRepository.update({ id: 'two', lineItems: lines('a', 'b') } as never, two)
    ).rejects.toThrow(LessonsAlreadyBilledError);
    await expect(
      InvoiceRepository.update({ id: 'two', lineItems: lines('b', 'c') } as never, two)
    ).resolves.toMatchObject({ totalCents: 9000 });
  });

  it('a draft that overlaps another invoice cannot be sent', async () => {
    seed('one', 'sent', 's-1', 'a');
    seed('draft', 'draft', 's-1', 'a');
    await expect(
      InvoiceRepository.update({ id: 'draft', status: 'sent' } as never, await stored('draft'))
    ).rejects.toThrow(LessonsAlreadyBilledError);
  });

  it('two that already overlap can still be paid and voided', async () => {
    seed('one', 'sent', 's-1', 'a');
    seed('two', 'sent', 's-1', 'a');
    await expect(
      InvoiceRepository.update({ id: 'one', status: 'paid' } as never, await stored('one'))
    ).resolves.toMatchObject({ status: 'paid' });
    await expect(
      InvoiceRepository.update({ id: 'two', status: 'void' } as never, await stored('two'))
    ).resolves.toMatchObject({ status: 'void' });
  });
});
