/**
 * Keeping staff bookkeeping out of a registration's customer note.
 *
 * `Registration.notes` is what the customer typed at checkout. It is mailed
 * verbatim to the class instructor the day before the class
 * (`instructor-class-notes.ts`) and to the studio when a registration is
 * confirmed (`registration-note-alert.ts`). `Registration.staffNotes` (#326)
 * is the admin-only field.
 *
 * `transfer-registration.ts` used to append its record ("Transferred from
 * registration …, Original Square payment …") to `notes`, and hand edits
 * followed the same pattern, so internal ids and invoice details went out in
 * the instructor email. This module holds the pure logic for writing staff
 * lines to `staffNotes` instead, and for moving the lines already stored in
 * `notes` across. No firebase-admin imports: unit-testable.
 */

/**
 * Paragraphs that staff wrote, never the customer. Matched at the start of a
 * blank-line-separated paragraph, which is how they were appended.
 */
export const STAFF_PARAGRAPH_PATTERNS: readonly RegExp[] = [
  // transfer-registration.ts, both directions
  /^Transferred from registration \S+ \(class \S+\) on \d{4}-\d{2}-\d{2}\./,
  /^Transferred to class \S+, new registration \S+ on \d{4}-\d{2}-\d{2}\./,
  // hand-written seat changes and invoices for the difference
  /^(Increased|Decreased|Reduced) from \d+ to \d+ seats? on \d{4}-\d{2}-\d{2}/,
  /^Square invoice #\d+/,
];

export function isStaffParagraph(paragraph: string): boolean {
  const trimmed = paragraph.trim();
  return STAFF_PARAGRAPH_PATTERNS.some((p) => p.test(trimmed));
}

function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

/** `existing` with `line` added as a new paragraph. */
export function appendStaffNote(
  existing: string | null | undefined,
  line: string,
): string {
  const current = (existing ?? '').trim();
  return current ? `${current}\n\n${line.trim()}` : line.trim();
}

export interface NotesSplit {
  /** What the customer wrote; `undefined` when nothing of theirs is left. */
  customerNotes: string | undefined;
  /** Staff paragraphs found in `notes`, in their original order. */
  staffParagraphs: string[];
}

/** Separate the staff paragraphs in a stored `notes` from the customer's. */
export function splitNotes(notes: string | null | undefined): NotesSplit {
  const customer: string[] = [];
  const staff: string[] = [];
  for (const p of paragraphs(notes ?? '')) {
    (isStaffParagraph(p) ? staff : customer).push(p);
  }
  return {
    customerNotes: customer.length > 0 ? customer.join('\n\n') : undefined,
    staffParagraphs: staff,
  };
}

/** The minimum of a stored registration this backfill reads. */
export interface StoredRegistrationNotes {
  id: string;
  notes?: unknown;
  staffNotes?: unknown;
}

export interface NotesMove {
  id: string;
  /** New customer note; `undefined` means delete the field. */
  notes: string | undefined;
  staffNotes: string;
  movedParagraphs: number;
}

/**
 * The write that moves this registration's staff paragraphs into
 * `staffNotes`, or `undefined` when there is nothing to move. Running it on
 * its own output gives `undefined`, so the backfill is safe to re-run.
 */
export function planNotesMove(
  doc: StoredRegistrationNotes,
): NotesMove | undefined {
  if (typeof doc.notes !== 'string') return undefined;
  const { customerNotes, staffParagraphs } = splitNotes(doc.notes);
  if (staffParagraphs.length === 0) return undefined;

  const existingStaff =
    typeof doc.staffNotes === 'string' ? doc.staffNotes : undefined;
  const staffNotes = staffParagraphs.reduce<string>(
    (acc, p) => appendStaffNote(acc, p),
    existingStaff ?? '',
  );
  return {
    id: doc.id,
    notes: customerNotes,
    staffNotes,
    movedParagraphs: staffParagraphs.length,
  };
}
