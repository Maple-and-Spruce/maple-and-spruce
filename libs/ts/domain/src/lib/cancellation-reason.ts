/**
 * Why a customer cancelled their class registration, picked from a list on the
 * website's cancel page. "Prefer not to say" is a choice, so the page can ask
 * everyone without holding anyone's refund back over it.
 */
export const CANCELLATION_REASONS = [
  { value: 'schedule-conflict', label: "I can't make that date or time" },
  { value: 'different-class', label: 'I want a different class or date' },
  { value: 'illness-or-emergency', label: 'Illness or a family emergency' },
  { value: 'booked-by-mistake', label: 'I booked by mistake' },
  { value: 'cost', label: 'Cost' },
  { value: 'other', label: 'Something else' },
  { value: 'prefer-not-to-say', label: 'Prefer not to say' },
] as const;

export type CancellationReason = (typeof CANCELLATION_REASONS)[number]['value'];

/** A stored or sent reason, or undefined if it is not one of ours. */
export function parseCancellationReason(
  raw: unknown
): CancellationReason | undefined {
  return CANCELLATION_REASONS.find((r) => r.value === raw)?.value;
}

/** The words the customer picked. */
export function cancellationReasonLabel(reason: CancellationReason): string {
  return CANCELLATION_REASONS.find((r) => r.value === reason)?.label ?? reason;
}
