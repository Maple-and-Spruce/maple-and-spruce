import { describe, expect, it } from 'vitest';
import {
  parseTransferOut,
  planMoveLinks,
  type StoredRegistration,
} from './link-moved-registrations-core';

const original: StoredRegistration = {
  id: 'reg-1',
  classId: 'class-1',
  status: 'cancelled',
  squarePaymentId: 'pay-1',
  staffNotes:
    'Called first\n\nTransferred to class class-2, new registration reg-2 on 2026-11-03.',
};
const current: StoredRegistration = {
  id: 'reg-2',
  classId: 'class-2',
  status: 'confirmed',
  squarePaymentId: 'pay-1',
  staffNotes:
    'Transferred from registration reg-1 (class class-1) on 2026-11-03. Original Square payment: pay-1.',
};

describe('planMoveLinks', () => {
  it('links a transfer the script recorded', () => {
    expect(planMoveLinks([original, current])).toEqual({
      links: [
        { fromId: 'reg-1', fromClassId: 'class-1', toId: 'reg-2', toClassId: 'class-2', movedOn: '2026-11-03' },
      ],
      problems: [],
      alreadyLinked: 0,
    });
  });

  it('reads transfers still recorded in the customer note', () => {
    expect(
      parseTransferOut({ notes: original.staffNotes, staffNotes: undefined })
    ).toMatchObject({ toId: 'reg-2' });
  });

  it('is a no-op once linked', () => {
    const plan = planMoveLinks([
      { ...original, movedToRegistrationId: 'reg-2' },
      { ...current, movedFromRegistrationId: 'reg-1' },
    ]);
    expect(plan).toEqual({ links: [], problems: [], alreadyLinked: 1 });
  });

  it('links each step of two moves in a row', () => {
    const plan = planMoveLinks([
      original,
      {
        ...current,
        status: 'cancelled',
        staffNotes: `${current.staffNotes}\n\nTransferred to class class-3, new registration reg-3 on 2026-11-10.`,
      },
      { ...current, id: 'reg-3', classId: 'class-3' },
    ]);
    expect(plan.links.map((l) => [l.fromId, l.toId])).toEqual([
      ['reg-1', 'reg-2'],
      ['reg-2', 'reg-3'],
    ]);
  });

  it.each([
    [[{ ...original, status: 'confirmed' }, current], /not cancelled/],
    [[original], /does not exist/],
    [[original, { ...current, classId: 'class-9' }], /not on the class/],
    [[original, { ...current, squarePaymentId: 'pay-9' }], /different Square payment/],
    [[original, { ...current, movedFromRegistrationId: 'reg-7' }], /already linked/],
  ])('leaves one that does not add up for a person', (docs, reason) => {
    const plan = planMoveLinks(docs);
    expect(plan.links).toEqual([]);
    expect(plan.problems).toEqual([{ id: 'reg-1', reason: expect.stringMatching(reason) }]);
  });
});
