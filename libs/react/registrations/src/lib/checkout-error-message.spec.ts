import { describe, expect, it } from 'vitest';
import {
  CHECKOUT_BUSY_MESSAGE,
  CHECKOUT_FALLBACK_MESSAGE,
  CHECKOUT_UNCONFIRMED_MESSAGE,
  CHECKOUT_VERIFICATION_REFUSED_MESSAGE,
  checkoutErrorMessage,
  isVerificationRefused,
  mayAlreadyBePaid,
} from './checkout-error-message';

describe('checkoutErrorMessage', () => {
  it("shows the server's own sentence, without the status code", () => {
    expect(
      checkoutErrorMessage({
        code: 'functions/invalid-argument',
        message: 'Your card was declined. Please try a different card. [400]',
      })
    ).toBe('Your card was declined. Please try a different card.');
  });

  it.each(['unavailable', 'resource-exhausted', 'RESOURCE_EXHAUSTED'])(
    'says nothing was charged when the request was turned away (%s)',
    (word) => {
      expect(checkoutErrorMessage({ message: word })).toBe(
        CHECKOUT_BUSY_MESSAGE
      );
    }
  );

  it.each(['internal', 'INTERNAL', 'deadline-exceeded', 'cancelled'])(
    'asks the buyer to check their email when the answer never came (%s)',
    (word) => {
      expect(checkoutErrorMessage(new Error(word))).toBe(
        CHECKOUT_UNCONFIRMED_MESSAGE
      );
    }
  );

  it('keeps a throttle reply, which is a sentence and not a code word', () => {
    const message = 'Too many attempts. Please wait a few minutes and try again.';
    expect(
      checkoutErrorMessage({ code: 'functions/resource-exhausted', message })
    ).toBe(message);
  });

  it('goes by the code when there is no message', () => {
    expect(checkoutErrorMessage({ code: 'functions/unavailable' })).toBe(
      CHECKOUT_BUSY_MESSAGE
    );
  });

  it('falls back when it knows nothing', () => {
    expect(checkoutErrorMessage(undefined)).toBe(CHECKOUT_FALLBACK_MESSAGE);
    expect(checkoutErrorMessage({})).toBe(CHECKOUT_FALLBACK_MESSAGE);
    expect(checkoutErrorMessage({ message: 'unknown' })).toBe(
      CHECKOUT_FALLBACK_MESSAGE
    );
  });
});

describe('mayAlreadyBePaid', () => {
  it('is true when the payment could have gone through', () => {
    expect(mayAlreadyBePaid(CHECKOUT_UNCONFIRMED_MESSAGE)).toBe(true);
    expect(
      mayAlreadyBePaid('Your payment went through, but we could not finish.')
    ).toBe(true);
  });

  it('is false for a decline or a busy server', () => {
    expect(mayAlreadyBePaid('Your card was declined.')).toBe(false);
    expect(mayAlreadyBePaid(CHECKOUT_BUSY_MESSAGE)).toBe(false);
  });
});

describe('isVerificationRefused', () => {
  // The server's reply to a missing App Check token, as the Firebase SDK
  // surfaces it: the server's sentence plus the code.
  const refused = {
    code: 'functions/unauthenticated',
    message: 'We could not verify this request. Please refresh the page and try again.',
  };

  it('recognises the App Check refusal', () => {
    expect(isVerificationRefused(refused)).toBe(true);
    expect(isVerificationRefused({ code: 'unauthenticated' })).toBe(true);
  });

  it('is false for a decline, a busy server, or nothing', () => {
    expect(
      isVerificationRefused({
        code: 'functions/invalid-argument',
        message: 'Your card was declined.',
      })
    ).toBe(false);
    expect(isVerificationRefused({ code: 'functions/unavailable' })).toBe(false);
    expect(isVerificationRefused(undefined)).toBe(false);
    expect(isVerificationRefused('unauthenticated')).toBe(false);
  });

  it('says nothing was charged, and does not tell the buyer to refresh', () => {
    const text = checkoutErrorMessage(refused);
    expect(text).toBe(CHECKOUT_VERIFICATION_REFUSED_MESSAGE);
    expect(text).not.toMatch(/refresh/i);
    expect(mayAlreadyBePaid(text)).toBe(false);
  });
});
