/**
 * What the class registration form needs to be in the page's own HTML.
 *
 * Webflow server-renders each code component when it builds the page, then the
 * browser takes that HTML over. The form used to render a spinner there, and
 * the visitor waited for the widget's code, reCAPTCHA and the class itself:
 * about 3 seconds on a computer and 17 on a slow phone (Dec 2026). Now the
 * server's HTML is the form, and the rest loads behind it.
 */
import type { PublicClass } from '@maple/ts/domain';

/**
 * A stand-in class to start the form with, from the CMS "Spots Display" field
 * that `mapClassToFieldData` writes. Undefined unless it plainly says seats
 * are open: "Waitlist Available" is a full class, and "4 slots open" is
 * private hours, whose form cannot start without the list of hours.
 *
 * The count can be a little behind. The real class replaces this one within
 * moments, and the server has the last word on every booking.
 */
export function classFromSpotsDisplay(
  classId: string,
  spotsDisplay: string | undefined,
): PublicClass | undefined {
  const spots = Number(
    /^\s*(\d+) spots? remaining\s*$/i.exec(spotsDisplay ?? '')?.[1],
  );
  if (!classId || !spots) return undefined;
  return {
    id: classId,
    name: '',
    slug: '',
    description: '',
    sessions: [],
    durationMinutes: 0,
    capacity: spots,
    spotsRemaining: spots,
    priceCents: 0,
    skillLevel: 'all-levels',
  };
}

/** Square sends a buyer back from its hosted checkout with `?reg=<id>`. */
export function isHostedCheckoutReturn(): boolean {
  return new URLSearchParams(window.location.search).has('reg');
}

const HOLD_STYLE_ID = 'ms-hold-registration-form';

/**
 * Runs from the server's HTML, before the widget's code arrives. Someone back
 * from paying on Square would otherwise see a blank form and might pay again,
 * so hide it until the widget can say "Confirming your payment".
 */
export const HOLD_FORM_SCRIPT = `if(/[?&]reg=/.test(location.search)&&!document.getElementById('${HOLD_STYLE_ID}')){var s=document.createElement('style');s.id='${HOLD_STYLE_ID}';s.textContent='code-island{visibility:hidden}';document.head.appendChild(s)}`;

export function releaseHeldForm(): void {
  document.getElementById(HOLD_STYLE_ID)?.remove();
}
