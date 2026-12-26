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
 * Runs from the server's HTML, before anything is drawn, and hides the form
 * for the two visitors the server could not know about:
 *
 * - Someone back from paying on Square, who would see a blank form and might
 *   pay again.
 * - Someone on the page of a class that has begun. The page hides
 *   registration for a past class, but only once it has fully loaded, so the
 *   form showed for up to 2.5 seconds on a slow phone.
 *
 * The class's start is on the page's hero, as `data-start` ("December 8,
 * 2026") and `data-time` ("6:30 PM"), both in studio time. GMT-4 is right in
 * summer and an hour early in winter, and with no clear time the day itself
 * counts. Holding too early only means the spinner, as before.
 *
 * Kept to plain old JavaScript: nothing compiles it.
 */
export const HOLD_FORM_SCRIPT = `(function(){
var h=document.querySelector('[data-start]'),c=h&&/\\d{1,2}:\\d{2}\\s*[AP]M/i.exec(h.getAttribute('data-time')||'');
var t=h?Date.parse(h.getAttribute('data-start')+' '+(c?c[0]:'12:00 AM')+' GMT-0400'):NaN;
if(!/[?&]reg=/.test(location.search)&&!(t<=Date.now()))return;
if(document.getElementById('${HOLD_STYLE_ID}'))return;
var s=document.createElement('style');s.id='${HOLD_STYLE_ID}';s.textContent='code-island{visibility:hidden}';document.head.appendChild(s);
})()`;

/** Show the widget again. True if the form was being held back. */
export function releaseHeldForm(): boolean {
  const style = document.getElementById(HOLD_STYLE_ID);
  style?.remove();
  return !!style;
}
