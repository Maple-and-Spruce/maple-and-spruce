import { isMovedAway, type Registration } from '@maple/ts/domain';

type ChipColor = 'success' | 'warning' | 'error' | 'default' | 'info';

const COLORS: Record<Registration['status'], ChipColor> = {
  confirmed: 'success',
  pending: 'warning',
  cancelled: 'error',
  refunded: 'info',
  'no-show': 'default',
};

/**
 * How a registration's status reads to staff. One moved to another class is
 * stored as `cancelled`, but nobody cancelled it, so it says so.
 */
export function registrationStatusChip(
  registration: Pick<Registration, 'status' | 'movedToRegistrationId'>
): { label: string; color: ChipColor } {
  if (isMovedAway(registration)) return { label: 'moved', color: 'default' };
  return {
    label: registration.status,
    color: COLORS[registration.status] ?? 'default',
  };
}

/** A class's roster page. */
export function classRosterHref(classId: string): string {
  return `/classes/${classId}/roster`;
}

/** The other registration of a move, on its class roster. */
export function registrationHref(
  classId: string,
  registrationId: string
): string {
  return `${classRosterHref(classId)}?registration=${registrationId}`;
}
