/**
 * Linking the registrations that `transfer-registration.ts` moved before the
 * portal kept structured links.
 *
 * All those transfers left was a staff note on each side, naming ids:
 *
 *   Transferred to class <classId>, new registration <regId> on <day>.
 *   Transferred from registration <regId> (class <classId>) on <day>. …
 *
 * Without links the cancelled original still looks like money the studio kept,
 * so its instructor earns a share of a payment the new class also earns on.
 * This holds the pure logic; no firebase-admin imports, so it is unit-testable.
 */

/** The parts of a stored registration this reads. */
export interface StoredRegistration {
  id: string;
  classId?: unknown;
  status?: unknown;
  squarePaymentId?: unknown;
  confirmationNumber?: unknown;
  notes?: unknown;
  staffNotes?: unknown;
  movedToRegistrationId?: unknown;
  movedFromRegistrationId?: unknown;
}

export interface MoveLink {
  fromId: string;
  fromClassId: string;
  toId: string;
  toClassId: string;
  /** `YYYY-MM-DD`, from the note. */
  movedOn: string;
}

export interface LinkPlan {
  links: MoveLink[];
  /** Transfers found that do not add up, for a person to check. Ids only. */
  problems: Array<{ id: string; reason: string }>;
  /** Transfers already linked. */
  alreadyLinked: number;
}

const TRANSFERRED_OUT =
  /Transferred to class (\S+), new registration (\S+) on (\d{4}-\d{2}-\d{2})\./g;

/** The transfer a cancelled original records, if any. The last one, if several. */
export function parseTransferOut(
  doc: Pick<StoredRegistration, 'notes' | 'staffNotes'>
): { toClassId: string; toId: string; movedOn: string } | undefined {
  // `notes` too: transfers were written there until staff notes existed.
  const text = [doc.notes, doc.staffNotes]
    .filter((t): t is string => typeof t === 'string')
    .join('\n\n');
  const last = [...text.matchAll(TRANSFERRED_OUT)].at(-1);
  return last && { toClassId: last[1], toId: last[2], movedOn: last[3] };
}

function mismatch(
  from: StoredRegistration,
  to: StoredRegistration | undefined,
  toClassId: string
): string | undefined {
  if (from.status !== 'cancelled') {
    return `has a transfer note but is ${String(from.status)}, not cancelled`;
  }
  if (!to) return 'the registration it was transferred to does not exist';
  if (to.classId !== toClassId) {
    return `${to.id} is not on the class the note names`;
  }
  if ((from.squarePaymentId ?? null) !== (to.squarePaymentId ?? null)) {
    return `${to.id} has a different Square payment`;
  }
  if (to.movedFromRegistrationId && to.movedFromRegistrationId !== from.id) {
    return `${to.id} is already linked to another registration`;
  }
  return undefined;
}

/** What to link. Running it again after applying finds nothing to do. */
export function planMoveLinks(docs: readonly StoredRegistration[]): LinkPlan {
  const byId = new Map(docs.map((d) => [d.id, d]));
  const plan: LinkPlan = { links: [], problems: [], alreadyLinked: 0 };

  for (const from of docs) {
    const out = parseTransferOut(from);
    if (!out) continue;
    const to = byId.get(out.toId);
    if (from.movedToRegistrationId && to?.movedFromRegistrationId === from.id) {
      plan.alreadyLinked += 1;
      continue;
    }
    const reason = mismatch(from, to, out.toClassId);
    if (reason) {
      plan.problems.push({ id: from.id, reason });
      continue;
    }
    plan.links.push({
      fromId: from.id,
      fromClassId: String(from.classId),
      toId: out.toId,
      toClassId: out.toClassId,
      movedOn: out.movedOn,
    });
  }
  return plan;
}
