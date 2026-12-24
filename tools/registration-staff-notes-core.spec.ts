import { describe, it, expect } from 'vitest';
import {
  appendStaffNote,
  isStaffParagraph,
  planNotesMove,
  splitNotes,
} from './registration-staff-notes-core';

const TRANSFER_IN =
  'Transferred from registration REGaaaaaaaaaaaaaaaa01 (class CLSaaaaaaaaaaaaaaa01) on 2026-10-24. Original Square payment: PAYtest0001.';
const TRANSFER_OUT =
  'Transferred to class CLSaaaaaaaaaaaaaaa02, new registration REGaaaaaaaaaaaaaaaa02 on 2026-10-24.';
const SEAT_CHANGE =
  "Increased from 3 to 4 seats on 2026-10-24 at the customer's request. The 4th seat is invoiced separately; pricePaidCents still reflects the original 3 seats.";
const INVOICE =
  'Square invoice #000001 ($10.60 incl. 6% tax) sent 2026-10-25 for the 4th seat.';
const CUSTOMER =
  'If another seat opens up we would love it, we are usually a group of 4.';

describe('isStaffParagraph', () => {
  it.each([TRANSFER_IN, TRANSFER_OUT, SEAT_CHANGE, INVOICE])(
    'recognises staff text: %s',
    (p) => expect(isStaffParagraph(p)).toBe(true),
  );

  it.each([
    CUSTOMER,
    'Vegetarian, please.',
    // A customer can mention a transfer in their own words; only the
    // script's exact phrasing is staff text.
    'Transferred from the Tuesday class, hope that is ok!',
    'Square invoice?',
  ])('leaves customer text alone: %s', (p) =>
    expect(isStaffParagraph(p)).toBe(false),
  );
});

describe('appendStaffNote', () => {
  it('starts the field when there is nothing yet', () => {
    expect(appendStaffNote(undefined, TRANSFER_IN)).toBe(TRANSFER_IN);
    expect(appendStaffNote('  ', TRANSFER_IN)).toBe(TRANSFER_IN);
  });

  it('adds a paragraph after what staff already wrote', () => {
    expect(appendStaffNote('Called, all set.', TRANSFER_IN)).toBe(
      `Called, all set.\n\n${TRANSFER_IN}`,
    );
  });
});

describe('splitNotes', () => {
  it('separates the customer note from the staff paragraphs after it', () => {
    // The shape that reached the instructor: a customer note followed by a
    // transfer record, a seat change and an invoice.
    const notes = [CUSTOMER, TRANSFER_IN, SEAT_CHANGE, INVOICE].join('\n\n');
    expect(splitNotes(notes)).toEqual({
      customerNotes: CUSTOMER,
      staffParagraphs: [TRANSFER_IN, SEAT_CHANGE, INVOICE],
    });
  });

  it('leaves no customer note when staff wrote all of it', () => {
    expect(splitNotes(TRANSFER_OUT)).toEqual({
      customerNotes: undefined,
      staffParagraphs: [TRANSFER_OUT],
    });
  });

  it('keeps a multi-paragraph customer note intact', () => {
    const notes = `${CUSTOMER}\n\nAlso, nut allergy.`;
    expect(splitNotes(notes)).toEqual({
      customerNotes: notes,
      staffParagraphs: [],
    });
  });

  it('handles nothing', () => {
    expect(splitNotes(undefined)).toEqual({
      customerNotes: undefined,
      staffParagraphs: [],
    });
  });
});

describe('planNotesMove', () => {
  it('moves staff paragraphs after existing staff notes', () => {
    expect(
      planNotesMove({
        id: 'r1',
        notes: `${CUSTOMER}\n\n${TRANSFER_IN}\n\n${INVOICE}`,
        staffNotes: 'Called, all set.',
      }),
    ).toEqual({
      id: 'r1',
      notes: CUSTOMER,
      staffNotes: `Called, all set.\n\n${TRANSFER_IN}\n\n${INVOICE}`,
      movedParagraphs: 2,
    });
  });

  it('empties the customer note when none of it was theirs', () => {
    expect(planNotesMove({ id: 'r2', notes: TRANSFER_OUT })).toEqual({
      id: 'r2',
      notes: undefined,
      staffNotes: TRANSFER_OUT,
      movedParagraphs: 1,
    });
  });

  it('skips a registration with only a customer note, or none', () => {
    expect(planNotesMove({ id: 'r3', notes: CUSTOMER })).toBeUndefined();
    expect(planNotesMove({ id: 'r4' })).toBeUndefined();
    expect(planNotesMove({ id: 'r5', notes: 42 })).toBeUndefined();
  });

  it('is a no-op on its own output, so a re-run writes nothing', () => {
    const move = planNotesMove({
      id: 'r6',
      notes: `${CUSTOMER}\n\n${TRANSFER_IN}`,
    });
    expect(
      planNotesMove({
        id: 'r6',
        notes: move?.notes,
        staffNotes: move?.staffNotes,
      }),
    ).toBeUndefined();
  });
});
