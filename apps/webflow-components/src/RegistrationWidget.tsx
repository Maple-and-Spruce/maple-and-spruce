/**
 * Registration Widget — self-contained class registration + payment component.
 *
 * Designed for embedding in Webflow via Code Components.
 * Reuses RegistrationCheckoutForm and related components from the existing library.
 * No Next.js dependencies — all routing/navigation is handled inline.
 */
import {
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useRef,
} from 'react';
import {
  Box,
  Typography,
  CircularProgress,
  Alert,
  Button,
  Divider,
  TextField,
  Stack,
  ThemeProvider,
} from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import PrintIcon from '@mui/icons-material/Print';
import { httpsCallable } from 'firebase/functions';
import { theme } from '@maple/react/theme';
import {
  EmailTypoHint,
  FreeCancellationNote,
  RegistrationCheckoutForm,
} from '@maple/react/registrations';
import type { RequiredAgreementTemplate } from '@maple/react/registrations';
import type { PublicClass } from '@maple/ts/domain';
import type {
  GetPublicClassRequest,
  GetPublicClassResponse,
  CalculateRegistrationCostRequest,
  CalculateRegistrationCostResponse,
  CreateRegistrationRequest,
  CreateRegistrationResponse,
  CreateRegistrationCheckoutLinkRequest,
  CreateRegistrationCheckoutLinkResponse,
  GetRegistrationStatusRequest,
  GetRegistrationStatusResponse,
  GetRequiredAgreementsForClassRequest,
  GetRequiredAgreementsForClassResponse,
  InlineAgreementSigningData,
  AddToClassWaitlistRequest,
  AddToClassWaitlistResponse,
  PreviewGiftCardForClassRequest,
  RegistrationGiftInput,
  PreviewGiftCardForClassResponse,
} from '@maple/ts/firebase/api-types';
import {
  classCalendarEntries,
  formatCentsAsDollars,
  freeCancellationUntil,
  isRegistrationWindowOpen,
  type ClassCalendarEntry,
  giftCardEndingText,
  errorMessageFor,
} from '@maple/ts/domain';
import {
  checkWidgetVerification,
  getWidgetFunctions,
  routeCallable,
  startAppCheck,
} from './firebase-init';
import {
  trackAddClassToCart,
  trackBeginClassRegistration,
  trackPurchaseClass,
  trackViewClass,
} from './lib/class-analytics';
import { readMetaAttribution } from './lib/meta-attribution';
import { readGaAttribution } from './lib/ga-attribution';
import { warmup } from './lib/warmup';
import {
  classFromSpotsDisplay,
  HOLD_FORM_SCRIPT,
  isHostedCheckoutReturn,
  releaseHeldForm,
} from './lib/instant-form';
import { scrollToConfirmation } from './lib/scroll-to-confirmation';
import { AddToCalendarButton, AddToCalendarOptions } from './AddToCalendar';
import { ShareClass } from './ShareClass';
import type { ShareableClass } from './lib/share-class';

/**
 * Format duration in minutes to a human-readable string.
 * Examples: 60 -> "1 hour", 90 -> "1.5 hours", 120 -> "2 hours"
 */
function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  if (Number.isInteger(hours)) {
    return hours === 1 ? '1 hour' : `${hours} hours`;
  }
  return `${hours} hours`;
}

/**
 * Format a skill level enum value for display.
 */
function formatSkillLevel(level: string): string {
  switch (level) {
    case 'all-levels':
      return 'All Levels';
    case 'beginner':
      return 'Beginner';
    case 'intermediate':
      return 'Intermediate';
    case 'advanced':
      return 'Advanced';
    default:
      return level;
  }
}

/**
 * Format an ISO date string to a localized, readable date/time.
 */
function formatClassDateTime(isoString: string): string {
  const date = new Date(isoString);
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * Shown once registration has closed: the class has started, or staff set an
 * earlier `registrationClosesAt`. The server refuses to price or take a
 * booking from then on (`isClassRegistrationOpen`), so the form would only
 * lead a visitor to a failure at the payment step. A waitlist is no use
 * either, since no seat will open for a class that has begun.
 */
export function RegistrationClosedPanel() {
  return (
    <Box
      data-testid="registration-closed"
      sx={{ textAlign: 'center', py: 4, px: 2 }}
    >
      <Typography variant="h6" component="p" sx={{ mb: 1 }}>
        Registration is closed
      </Typography>
      <Typography variant="body2" color="textSecondary" sx={{ mb: 3 }}>
        We are no longer taking sign-ups for this class.
      </Typography>
      <Button
        variant="contained"
        href="https://mapleandsprucefolkarts.com/upcoming-classes"
      >
        See upcoming classes
      </Button>
      <Typography variant="body2" color="textSecondary" sx={{ mt: 2 }}>
        Questions? Email{' '}
        <a href="mailto:katie@mapleandsprucefolkarts.com">
          katie@mapleandsprucefolkarts.com
        </a>
      </Typography>
    </Box>
  );
}

/**
 * Sold-out fallback shown when `spotsRemaining <= 0`: an informal waitlist
 * signup.
 *
 * "Other upcoming dates" used to live here too, loaded from a
 * `getRelatedPublicClasses` callable. That function sat in the `maple-core`
 * bundle (~6.1s cold, ADR-031) and only ever ran on a full class, so it was
 * effectively always a cold start and the section took seconds to appear.
 * The class template page now renders those cards natively from the Webflow
 * CMS — a Collection List filtered on the class's `category` Reference field
 * — so they are in the HTML at first paint. See legacy #776.
 */
function SoldOutPanel({
  classId,
  functions,
}: {
  classId: string;
  functions: ReturnType<typeof getWidgetFunctions>;
}) {
  const [email, setEmail] = useState('');
  const [waitlistState, setWaitlistState] = useState<
    | { status: 'idle' }
    | { status: 'submitting' }
    | { status: 'success'; alreadyOnList: boolean }
    | { status: 'error'; message: string }
  >({ status: 'idle' });

  const handleWaitlistSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) {
      setWaitlistState({
        status: 'error',
        message: 'Please enter your email.',
      });
      return;
    }
    setWaitlistState({ status: 'submitting' });
    try {
      const call = httpsCallable<
        AddToClassWaitlistRequest,
        AddToClassWaitlistResponse
      >(functions, 'addToClassWaitlist');
      const result = await call({ classId, email: trimmed });
      setWaitlistState({
        status: 'success',
        alreadyOnList: !result.data.added,
      });
    } catch (err) {
      const message =
        errorMessageFor(err, 'Something went wrong. Please try again.');
      setWaitlistState({ status: 'error', message });
    }
  };

  return (
    <Box>
      {/*
        Waitlist signup — the primary action for a full class, so it leads.
        On the class page the Webflow template renders its own "Join Waitlist"
        heading + "this class is full…" subtext (CMS conditional visibility)
        directly above this widget, so the panel deliberately omits a full-state
        banner and repeats none of that copy — just the first-come fine print.
      */}
      <Box>
        <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
          If a spot opens, we email everyone on the list and it goes to whoever
          registers first. We may also email you once about similar classes
          with open spots.
        </Typography>

        {waitlistState.status === 'success' ? (
          <Alert severity="success">
            {waitlistState.alreadyOnList
              ? "You're already on the list. We'll email you if a spot opens."
              : "You're on the list. We'll email you if a spot opens."}
          </Alert>
        ) : (
          <Box component="form" onSubmit={handleWaitlistSubmit}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              sx={{
                alignItems: { sm: 'flex-start' }
              }}
            >
              <TextField
                type="email"
                label="Email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                size="small"
                fullWidth
                required
                disabled={waitlistState.status === 'submitting'}
              />
              <Button
                type="submit"
                variant="contained"
                color="primary"
                disabled={waitlistState.status === 'submitting'}
                sx={{ whiteSpace: 'nowrap' }}
              >
                {waitlistState.status === 'submitting'
                  ? 'Joining…'
                  : 'Join waitlist'}
              </Button>
            </Stack>
            <EmailTypoHint email={email} onAccept={setEmail} />
            {waitlistState.status === 'error' && (
              <Alert severity="error" sx={{ mt: 1.5 }}>
                {waitlistState.message}
              </Alert>
            )}
          </Box>
        )}
      </Box>
    </Box>
  );
}

interface RegistrationWidgetProps {
  classId: string;
  squareAppId: string;
  squareLocationId: string;
  env: string;
  applePayCheckoutUrl?: string;
  showDigitalWallets?: string;
  /**
   * 'show' offers "Have a gift card or class voucher?" at checkout (#301). Anything else
   * (the default 'hide') leaves the form exactly as it was.
   */
  giftCardsEnabled?: string;
  /**
   * 'short' asks for name, email and number of people first and tucks the
   * rest behind a link. Anything else (the default 'full') is the form as it
   * has always been. Adding `?design=new` to the page address also shows the
   * short form, to preview it with the new class page.
   */
  formLayout?: string;
  /**
   * 'show' offers class texts. Leave it hidden until the carriers approve the
   * number, or people would sign up for texts that never come.
   */
  classTexts?: string;
  /**
   * The class's "Spots Display" from the Webflow CMS, such as "3 spots
   * remaining". With it, the form is in the page's own HTML and can be typed
   * in before anything else has loaded. Without it (or for a full class or
   * private hours) the widget shows a spinner until the class arrives.
   */
  spotsDisplay?: string;
}

/** What a gift card paid, for the success screen (#301). Last 4 only. */
interface GiftCardPaymentDetails {
  giftCardLast4?: string;
  giftCardPaidCents?: number;
  cardPaidCents?: number;
  classCertificateCoverCents?: number;
}

interface ConfirmedState {
  status: 'confirmed';
  confirmationNumber: string;
  customerName: string;
  customerEmail: string;
  className: string;
  pricePaidCents: number;
  quantity: number;
  classDate: string;
  /** One per session the buyer attends, for Add to Calendar. */
  calendarEntries: ClassCalendarEntry[];
  classDurationMinutes: number;
  skillLevel: string;
  location?: string;
  agreementsSigned?: boolean;
  giftCard?: GiftCardPaymentDetails;
  /** ISO free cancellation deadline, only while it is still ahead. */
  freeCancellationUntil?: string;
  /** Set when the first seat is a gift. */
  gift?: { recipientName: string; sendTo: 'recipient' | 'buyer' };
  /** Set only while a friend could still book. */
  shareClass?: ShareableClass;
}

type WidgetState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      publicClass: PublicClass;
      requiredAgreements: RequiredAgreementTemplate[];
      /**
       * Decided once, when the class loads. The server's verdict
       * (`PublicClass.registrationOpen`, judged on its clock) wins; the same
       * rule on the visitor's clock covers a server older than the field.
       * Fixed for the life of the page so a re-render mid-payment can never
       * swap the form out from under a buyer; the server still has the last
       * word on a late submit.
       */
      registrationOpen: boolean;
    }
  // Buyer returned from Square's hosted checkout (?reg=<id>); we're polling for
  // the webhook to confirm. `timedOut` = still pending after the poll window.
  | { status: 'confirming'; customerEmail?: string; timedOut: boolean }
  | ConfirmedState;

/**
 * Build the `confirmed` widget state from a class + payment details. Shared by
 * the inline-payment success path and the hosted-checkout return path.
 */
function buildConfirmedState(
  pc: PublicClass,
  details: {
    confirmationNumber: string;
    customerName: string;
    customerEmail: string;
    pricePaidCents: number;
    quantity: number;
    agreementsSigned?: boolean;
    /** Private hours: the hour booked, which is what the buyer attends. */
    slotStart?: string;
    gift?: ConfirmedState['gift'];
  } & GiftCardPaymentDetails,
  /** Spots open after this booking; sharing a full class helps nobody. */
  spotsLeft: number
): ConfirmedState {
  const firstSessionIso =
    details.slotStart ?? pc.sessions?.[0]?.dateTime ?? '';
  return {
    status: 'confirmed',
    confirmationNumber: details.confirmationNumber,
    customerName: details.customerName,
    customerEmail: details.customerEmail,
    className: pc.name,
    pricePaidCents: details.pricePaidCents,
    quantity: details.quantity,
    classDate: firstSessionIso,
    calendarEntries: classCalendarEntries({
      name: pc.name,
      sessions: pc.sessions ?? [],
      durationMinutes: pc.durationMinutes,
      location: pc.location,
      confirmationNumber: details.confirmationNumber,
      slotStart: details.slotStart,
    }),
    classDurationMinutes: pc.durationMinutes,
    skillLevel: pc.skillLevel,
    location: pc.location,
    agreementsSigned: details.agreementsSigned,
    ...(details.gift ? { gift: details.gift } : {}),
    freeCancellationUntil: freeCancellationUntil(
      { sessions: pc.sessions ?? [], slotStart: details.slotStart },
      new Date()
    )?.toISOString(),
    shareClass:
      spotsLeft > 0
        ? {
            classId: pc.id,
            className: pc.name,
            slug: pc.slug,
            startsAt: pc.sessions?.[0]?.dateTime,
            multipleSessions: (pc.sessions?.length ?? 0) > 1,
            privateHours: pc.format === 'privateHours',
          }
        : undefined,
    ...(details.giftCardPaidCents
      ? {
          giftCard: {
            giftCardLast4: details.giftCardLast4,
            giftCardPaidCents: details.giftCardPaidCents,
            cardPaidCents: details.cardPaidCents,
            classCertificateCoverCents: details.classCertificateCoverCents,
          },
        }
      : {}),
  };
}

export function RegistrationWidget({
  classId,
  squareAppId,
  squareLocationId,
  env,
  applePayCheckoutUrl,
  showDigitalWallets,
  giftCardsEnabled,
  formLayout,
  classTexts,
  spotsDisplay,
}: RegistrationWidgetProps) {
  const digitalWalletsEnabled = showDigitalWallets === 'show';
  const giftCardsOn = giftCardsEnabled === 'show';
  const [state, setState] = useState<WidgetState>({ status: 'loading' });
  const [calendarOpen, setCalendarOpen] = useState(false);
  // Read after mount, never while rendering: Webflow renders this component on
  // its server, where there is no address, and the two must match. The form
  // itself only appears once the class has loaded, so nothing visibly swaps.
  const [previewingNewDesign, setPreviewingNewDesign] = useState(false);
  useEffect(() => {
    setPreviewingNewDesign(
      new URLSearchParams(window.location.search).get('design') === 'new'
    );
  }, []);

  const functions = useMemo(
    () => getWidgetFunctions(env, { appCheck: 'later' }),
    [env]
  );

  // What the form can start with before the class arrives, from the CMS.
  const [formHeld, setFormHeld] = useState(false);
  const startingClass = useMemo(
    () => classFromSpotsDisplay(classId, spotsDisplay),
    [classId, spotsDisplay]
  );
  // Someone back from paying on Square, or on a class that has begun, must not
  // be shown the form. The server cannot tell, so a script in its HTML hides
  // it for them; from here on they get the spinner until the class arrives.
  useLayoutEffect(() => {
    const wasHeld = releaseHeldForm();
    if (wasHeld || isHostedCheckoutReturn()) setFormHeld(true);
  }, []);

  // Fetch class details on mount
  useEffect(() => {
    if (!classId) {
      setState({ status: 'error', message: 'No class ID provided.' });
      return;
    }

    // Pre-warm the checkout callables the user will hit shortly (Pay
    // submit). The page-mount fetches can't benefit from warmup — they fire
    // too early — but these typically run 5–60s later, by which point the
    // warmup ping has spun their container up. The discount recalc needs no
    // ping: it is on `publicSite`, which the mount fetch has already woken.
    warmup(functions, 'createRegistration', 'createRegistrationCheckoutLink');

    // Poll getRegistrationStatus for a returning hosted-checkout buyer. Returns
    // true if it took over the UI (confirmed or a "confirming payment" state),
    // false if there's nothing to show (lookup failed / not confirmed) and the
    // normal registration form should render.
    const showHostedCheckoutReturn = async (
      registrationId: string,
      publicClass: PublicClass
    ): Promise<boolean> => {
      const getRegistrationStatus = routeCallable<
        GetRegistrationStatusRequest,
        GetRegistrationStatusResponse
      >(functions, 'publicSite', 'getRegistrationStatus');

      const MAX_POLLS = 6;
      const POLL_MS = 3000;
      for (let attempt = 0; attempt <= MAX_POLLS; attempt++) {
        let res: GetRegistrationStatusResponse;
        try {
          res = (await getRegistrationStatus({ registrationId })).data;
        } catch {
          return false; // lookup failed — fall back to the form
        }

        if (res.status === 'confirmed' && res.confirmation) {
          setState(
            buildConfirmedState(
              publicClass,
              {
                confirmationNumber: res.confirmation.confirmationNumber ?? '',
                customerName: res.confirmation.customerName,
                customerEmail: res.confirmation.customerEmail,
                pricePaidCents: res.confirmation.pricePaidCents,
                quantity: res.confirmation.quantity,
                slotStart: res.confirmation.slotStart,
                gift: res.confirmation.gift,
              },
              // Loaded after the booking was held, so it is already counted.
              publicClass.spotsRemaining
            )
          );
          return true;
        }
        if (res.status !== 'pending') {
          // not-found / cancelled / refunded — nothing to confirm.
          return false;
        }

        // Still pending — the webhook hasn't landed yet. Show a confirming
        // state and poll again.
        setState({ status: 'confirming', timedOut: false });
        if (attempt < MAX_POLLS) {
          await new Promise((r) => setTimeout(r, POLL_MS));
        }
      }

      // Payment almost certainly succeeded (Square only redirects here after
      // payment) but the webhook is lagging — reassure rather than dead-end.
      setState({ status: 'confirming', timedOut: true });
      return true;
    };

    const fetchClass = async () => {
      setState({ status: 'loading' });
      try {
        const getPublicClass = routeCallable<
          GetPublicClassRequest,
          GetPublicClassResponse
        >(functions, 'publicSite', 'getPublicClass');

        const getRequiredAgreements = routeCallable<
          GetRequiredAgreementsForClassRequest,
          GetRequiredAgreementsForClassResponse
        >(functions, 'publicSite', 'getRequiredAgreementsForClass');

        // Fetch class and required agreements in parallel
        const [classResult, agreementsResult] = await Promise.all([
          getPublicClass({ id: classId }),
          getRequiredAgreements({ classId }).catch(() => ({
            data: { agreements: [] as GetRequiredAgreementsForClassResponse['agreements'] },
          })),
        ]);

        const publicClass = classResult.data.class;

        // Joining the waitlist and paying need App Check; reading did not.
        // Before the form is told, since it asks at once if this browser can
        // get a token.
        startAppCheck(env);

        // Hosted-checkout return: Square sends the buyer back with ?reg=<id>
        // after paying. Verify the payment landed (the webhook is the source of
        // truth — never trust the param) and show a real confirmation instead
        // of a blank form, so a buyer who paid doesn't pay again.
        const regId =
          typeof window !== 'undefined'
            ? new URLSearchParams(window.location.search).get('reg')
            : null;
        if (regId) {
          const shown = await showHostedCheckoutReturn(regId, publicClass);
          if (shown) return; // confirmed or confirming — don't render the form
        }

        setState({
          status: 'ready',
          publicClass,
          requiredAgreements: agreementsResult.data.agreements,
          registrationOpen:
            publicClass.registrationOpen ??
            isRegistrationWindowOpen(publicClass),
        });
        trackViewClass(
          typeof window !== 'undefined' ? window : null,
          {
            classId: publicClass.id,
            className: publicClass.name,
            priceCents: publicClass.priceCents,
          }
        );
      } catch (err) {
        console.error('Failed to fetch class:', err);
        setState({
          status: 'error',
          message: 'Unable to load class details. Please try again.',
        });
      }
    };

    fetchClass();
  }, [classId, env, functions]);

  // Counted once per class page, on the first change to any field.
  const startedClassId = useRef<string | null>(null);
  const handleFormStarted = useCallback((cls: PublicClass): void => {
    if (startedClassId.current === cls.id) return;
    startedClassId.current = cls.id;
    trackBeginClassRegistration(
      typeof window !== 'undefined' ? window : null,
      { classId: cls.id, className: cls.name, priceCents: cls.priceCents }
    );
  }, []);

  // The first change can come before the class it is about.
  const startedEarly = useRef(false);
  useEffect(() => {
    if (state.status === 'ready' && startedEarly.current) {
      startedEarly.current = false;
      handleFormStarted(state.publicClass);
    }
  }, [state, handleFormStarted]);

  const handleCalculateCost = useCallback(
    async (
      calcClassId: string,
      quantity: number,
      discountCode?: string
    ): Promise<CalculateRegistrationCostResponse> => {
      const calculateCost = routeCallable<
        CalculateRegistrationCostRequest,
        CalculateRegistrationCostResponse
      >(functions, 'publicSite', 'calculateRegistrationCost');

      const result = await calculateCost({
        classId: calcClassId,
        quantity,
        discountCode,
      });
      return result.data;
    },
    [functions]
  );

  const handleSubmit = useCallback(
    async (data: {
      classId: string;
      customerEmail: string;
      customerName: string;
      customerPhone?: string;
      marketingOptIn?: boolean;
      textReminderOptIn?: boolean;
      textReviewOptIn?: boolean;
      quantity: number;
      discountCode?: string;
      notes?: string;
      paymentNonce: string;
      giftCardNonce?: string;
      agreements?: InlineAgreementSigningData[];
      gift?: RegistrationGiftInput;
      slotStart?: string;
      groupSize?: number;
    }): Promise<CreateRegistrationResponse> => {
      const createRegistration = httpsCallable<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >(functions, 'createRegistration');

      if (state.status === 'ready') {
        trackAddClassToCart(
          typeof window !== 'undefined' ? window : null,
          {
            classId: state.publicClass.id,
            className: state.publicClass.name,
            priceCents: state.publicClass.priceCents,
            quantity: data.quantity,
          }
        );
      }

      // Snapshot _fbp/_fbc and the GA4 ids at submit time so the server-side
      // Meta CAPI and GA4 `purchase` events can credit this sale to the ad
      // click / session it came from.
      const result = await createRegistration({
        ...data,
        metaAttribution: readMetaAttribution(
          typeof window !== 'undefined' ? window : null
        ),
        gaAttribution: readGaAttribution(
          typeof window !== 'undefined' ? window : null
        ),
      });
      return result.data;
    },
    [functions, state]
  );

  /**
   * Hosted-checkout fallback: when the embedded card form can't initialize
   * (e.g. Safari ITP), reserve the spot and get a Square-hosted checkout URL to
   * redirect to. `returnUrl` is this page so Square sends the buyer back here
   * after paying (the server appends ?reg=<id>).
   */
  /** Private hours: wait for one booked hour of this class. */
  const handleJoinHourWaitlist = useCallback(
    async (slotStart: string, email: string): Promise<{ added: boolean }> => {
      const call = httpsCallable<
        AddToClassWaitlistRequest,
        AddToClassWaitlistResponse
      >(functions, 'addToClassWaitlist');
      const result = await call({ classId, email, slotStart });
      return { added: result.data.added };
    },
    [functions, classId]
  );

  /** Gift cards (#301): what a card would pay toward this class. */
  const handlePreviewGiftCard = useCallback(
    async (
      request: PreviewGiftCardForClassRequest
    ): Promise<PreviewGiftCardForClassResponse> => {
      const preview = routeCallable<
        PreviewGiftCardForClassRequest,
        PreviewGiftCardForClassResponse
      >(functions, 'giftCards', 'previewGiftCardForClass');
      const result = await preview(request);
      return result.data;
    },
    [functions]
  );

  const handleHostedCheckout = useCallback(
    async (data: {
      classId: string;
      customerEmail: string;
      customerName: string;
      customerPhone?: string;
      marketingOptIn?: boolean;
      textReminderOptIn?: boolean;
      textReviewOptIn?: boolean;
      quantity: number;
      additionalAttendees?: CreateRegistrationRequest['additionalAttendees'];
      discountCode?: string;
      notes?: string;
      agreements?: InlineAgreementSigningData[];
      gift?: RegistrationGiftInput;
      slotStart?: string;
      groupSize?: number;
    }): Promise<{ checkoutUrl: string }> => {
      const createLink = httpsCallable<
        CreateRegistrationCheckoutLinkRequest,
        CreateRegistrationCheckoutLinkResponse
      >(functions, 'createRegistrationCheckoutLink');

      const result = await createLink({
        ...data,
        returnUrl:
          typeof window !== 'undefined' ? window.location.href : undefined,
        // Square's hosted page redirects off-site, so no browser Pixel
        // `Purchase` ever fires on this path — the server event carrying these
        // cookies is the ONLY conversion signal Meta gets.
        metaAttribution: readMetaAttribution(
          typeof window !== 'undefined' ? window : null
        ),
        // Same for GA4: the server-side `purchase` is the only one this path
        // produces, and these ids are what credit it to the buyer's session.
        gaAttribution: readGaAttribution(
          typeof window !== 'undefined' ? window : null
        ),
      });
      return { checkoutUrl: result.data.checkoutUrl };
    },
    [functions]
  );

  // Bring the confirmation into view once payment completes. On a phone the
  // pay button sits far below the top of the widget, and when the buyer comes
  // back from the Apple Pay tab they were left staring at the page footer.
  const confirmationRef = useRef<HTMLDivElement>(null);
  const isConfirmed = state.status === 'confirmed';
  useEffect(() => {
    if (!isConfirmed) return;
    scrollToConfirmation(confirmationRef.current);
  }, [isConfirmed]);

  const handleSuccess = useCallback(
    (details: {
      confirmationNumber: string;
      customerName: string;
      customerEmail: string;
      pricePaidCents: number;
      quantity: number;
      agreementsSigned?: boolean;
      slotStart?: string;
      gift?: ConfirmedState['gift'];
    } & GiftCardPaymentDetails) => {
      if (state.status !== 'ready') return;

      const pc = state.publicClass;

      trackPurchaseClass(
        typeof window !== 'undefined' ? window : null,
        {
          classId: pc.id,
          className: pc.name,
          pricePaidCents: details.pricePaidCents,
          quantity: details.quantity,
          confirmationNumber: details.confirmationNumber,
        }
      );

      // `pc` was loaded before this booking, so its count doesn't include it.
      setState(
        buildConfirmedState(pc, details, pc.spotsRemaining - details.quantity)
      );
    },
    [state]
  );

  // One form from the first moment to the last, so nothing typed is lost when
  // the class arrives: it goes from the stand-in to the real class in place.
  const formClass =
    state.status === 'ready'
      ? state.registrationOpen &&
        state.publicClass.spotsRemaining > 0 &&
        squareAppId
        ? state.publicClass
        : undefined
      : state.status === 'loading' && !formHeld && squareAppId
        ? startingClass
        : undefined;
  const detailsLoading = state.status === 'loading';

  return (
    <ThemeProvider theme={theme}>
      <Box sx={{ width: '100%' }}>
        {startingClass && (
          <script dangerouslySetInnerHTML={{ __html: HOLD_FORM_SCRIPT }} />
        )}
        {state.status === 'loading' && !formClass && (
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              py: 8,
            }}
          >
            <CircularProgress />
          </Box>
        )}

        {state.status === 'error' && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {state.message}
          </Alert>
        )}

        {state.status === 'confirming' && (
          <Box sx={{ textAlign: 'center', py: 6 }}>
            {!state.timedOut && <CircularProgress sx={{ mb: 2 }} />}
            <Typography variant="h6" sx={{ mb: 1 }}>
              {state.timedOut
                ? 'Payment received — you’re all set!'
                : 'Confirming your payment…'}
            </Typography>
            <Typography variant="body2" color="textSecondary">
              {state.timedOut
                ? 'We’re finalizing your registration. A confirmation email is on its way — no need to pay again.'
                : 'Just a moment while we confirm your registration.'}
            </Typography>
          </Box>
        )}

        {state.status === 'ready' && !formClass && (
          <>
            {!state.registrationOpen ? (
              <RegistrationClosedPanel />
            ) : state.publicClass.spotsRemaining <= 0 ? (
              <SoldOutPanel
                classId={state.publicClass.id}
                functions={functions}
              />
            ) : (
              <Alert severity="warning">
                Registration is not currently available. Please contact us at
                katie@mapleandsprucefolkarts.com to register.
              </Alert>
            )}
          </>
        )}

        {/* Registration Form */}
        {formClass && (
          <Box
            // Private hours start from their own first open hour.
            key={formClass.format ?? 'seats'}
            onChangeCapture={() => {
              if (state.status === 'ready') handleFormStarted(state.publicClass);
              else startedEarly.current = true;
            }}
          >
            <RegistrationCheckoutForm
              publicClass={formClass}
              detailsLoading={detailsLoading}
              squareApplicationId={squareAppId}
              squareLocationId={squareLocationId}
              applePayCheckoutUrl={digitalWalletsEnabled ? applePayCheckoutUrl : undefined}
              showDigitalWallets={digitalWalletsEnabled}
              requiredAgreements={
                state.status === 'ready' ? state.requiredAgreements : undefined
              }
              onCalculateCost={handleCalculateCost}
              onSubmit={handleSubmit}
              onHostedCheckout={handleHostedCheckout}
              onSuccess={handleSuccess}
              onJoinHourWaitlist={handleJoinHourWaitlist}
              onPreviewGiftCard={giftCardsOn ? handlePreviewGiftCard : undefined}
              checkBrowserVerification={checkWidgetVerification}
              offerTexts={classTexts === 'show'}
              layout={
                formLayout === 'short' || previewingNewDesign ? 'short' : 'full'
              }
            />
          </Box>
        )}

        {state.status === 'confirmed' && (
          <Box
            ref={confirmationRef}
            className="registration-confirmation"
            sx={{ p: 4, textAlign: 'center' }}
          >
            {/* Success header */}
            <CheckCircleOutlineIcon
              color="success"
              sx={{ fontSize: 48, mb: 1 }}
            />
            <Typography variant="h5" gutterBottom sx={{
              fontWeight: 600
            }}>
              {state.gift
                ? `${state.gift.recipientName}'s seat is saved!`
                : "You're Registered!"}
            </Typography>
            {state.gift && (
              <Typography variant="body1" color="textSecondary">
                {state.gift.sendTo === 'recipient'
                  ? `We emailed ${state.gift.recipientName} to tell them. Your email has a card to print, too.`
                  : `We emailed you a card to print. We have not told ${state.gift.recipientName}, so it is yours to share.`}
              </Typography>
            )}

            <Divider sx={{ my: 2 }} />

            {/* Class details */}
            <Box sx={{ textAlign: 'left', mb: 2 }}>
              <Typography variant="h6" sx={{
                fontWeight: 600
              }}>
                {state.className}
              </Typography>
              <Typography variant="body1" color="textSecondary">
                {formatClassDateTime(state.classDate)}
              </Typography>
              <Typography variant="body2" color="textSecondary">
                {formatDuration(state.classDurationMinutes)} &middot;{' '}
                {formatSkillLevel(state.skillLevel)}
              </Typography>
              <Typography
                variant="body1"
                sx={{
                  fontWeight: 500,
                  mt: 1
                }}>
                ${(state.pricePaidCents / 100).toFixed(2)} paid
              </Typography>
              {state.giftCard && (
                <Box sx={{ mt: 0.5 }} data-testid="gift-card-paid">
                  {state.giftCard.giftCardPaidCents ? (
                    <Typography variant="body2" color="textSecondary">
                      Paid with gift card
                      {giftCardEndingText(state.giftCard.giftCardLast4)}:{' '}
                      {formatCentsAsDollars(state.giftCard.giftCardPaidCents)}
                    </Typography>
                  ) : null}
                  {state.giftCard.classCertificateCoverCents ? (
                    <Typography variant="body2" color="textSecondary">
                      Class voucher covered:{' '}
                      {formatCentsAsDollars(
                        state.giftCard.classCertificateCoverCents
                      )}
                    </Typography>
                  ) : null}
                  {state.giftCard.cardPaidCents ? (
                    <Typography variant="body2" color="textSecondary">
                      Paid by card:{' '}
                      {formatCentsAsDollars(state.giftCard.cardPaidCents)}
                    </Typography>
                  ) : null}
                </Box>
              )}
            </Box>

            {/* Waiver signed indicator */}
            {state.agreementsSigned && (
              <Alert
                severity="success"
                icon={<CheckCircleOutlineIcon />}
                sx={{ mb: 2, textAlign: 'left' }}
              >
                Waiver signed — no further action needed.
              </Alert>
            )}

            {/* Confirmation number — de-emphasized */}
            <Typography
              variant="body2"
              color="textSecondary"
              sx={{ mb: 2 }}
            >
              Confirmation:{' '}
              <Typography
                component="span"
                variant="body2"
                sx={{
                  fontFamily: 'monospace'
                }}
              >
                {state.confirmationNumber}
              </Typography>
            </Typography>

            <FreeCancellationNote
              variant="confirmation"
              deadline={
                state.freeCancellationUntil
                  ? new Date(state.freeCancellationUntil)
                  : undefined
              }
              confirmationNumber={state.confirmationNumber}
            />

            <Divider sx={{ my: 2 }} />

            {/* Action buttons */}
            <Box
              sx={{
                display: 'flex',
                justifyContent: 'center',
                gap: 2,
                mb: 3,
              }}
            >
              <AddToCalendarButton
                open={calendarOpen}
                onToggle={() => setCalendarOpen((o) => !o)}
              />
              <Button
                variant="outlined"
                color="primary"
                startIcon={<PrintIcon />}
                onClick={() => window.print()}
              >
                Print
              </Button>
            </Box>
            <AddToCalendarOptions
              open={calendarOpen}
              entries={state.calendarEntries}
            />

            {state.shareClass && <ShareClass cls={state.shareClass} />}

            {/* Email confirmation notice */}
            <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
              A confirmation email has been sent to{' '}
              <Typography
                component="span"
                variant="body2"
                sx={{
                  fontWeight: 500
                }}
              >
                {state.customerEmail}
              </Typography>
            </Typography>

            {/* Contact info */}
            <Typography variant="body2" color="textSecondary">
              Questions? Contact us at{' '}
              <Typography
                component="a"
                href="mailto:katie@mapleandsprucefolkarts.com"
                variant="body2"
                color="primary"
                sx={{
                  fontWeight: 500,
                  textDecoration: 'none'
                }}>
                katie@mapleandsprucefolkarts.com
              </Typography>
            </Typography>
          </Box>
        )}
      </Box>
    </ThemeProvider>
  );
}
