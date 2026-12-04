import { describe, expect, it } from 'vitest';
import {
  APPLE_PAY_MESSAGE,
  parseApplePayPageMessage,
  parseApplePayWindowMessage,
} from './apple-pay-handoff';

describe('parseApplePayWindowMessage', () => {
  it('reads a token', () => {
    expect(
      parseApplePayWindowMessage({ type: 'APPLE_PAY_TOKEN', token: 'cnon:abc' })
    ).toEqual({ type: APPLE_PAY_MESSAGE.token, token: 'cnon:abc' });
  });

  it('reads a known step', () => {
    expect(
      parseApplePayWindowMessage({ type: 'APPLE_PAY_STATUS', step: 'cancelled' })
    ).toEqual({ type: APPLE_PAY_MESSAGE.status, step: 'cancelled' });
  });

  it.each([
    undefined,
    'APPLE_PAY_TOKEN',
    { type: 'APPLE_PAY_TOKEN' },
    { type: 'APPLE_PAY_TOKEN', token: '' },
    { type: 'APPLE_PAY_STATUS', step: 'charged' },
    { type: 'SOMETHING_ELSE', token: 'x' },
  ])('ignores anything else (%j)', (data) => {
    expect(parseApplePayWindowMessage(data)).toBeUndefined();
  });
});

describe('parseApplePayPageMessage', () => {
  it('reads received and both results', () => {
    expect(parseApplePayPageMessage({ type: 'APPLE_PAY_RECEIVED' })).toEqual({
      type: APPLE_PAY_MESSAGE.received,
    });
    expect(
      parseApplePayPageMessage({ type: 'APPLE_PAY_RESULT', ok: true })
    ).toEqual({ type: APPLE_PAY_MESSAGE.result, ok: true });
    expect(
      parseApplePayPageMessage({
        type: 'APPLE_PAY_RESULT',
        ok: false,
        message: 'Your card was declined.',
      })
    ).toEqual({
      type: APPLE_PAY_MESSAGE.result,
      ok: false,
      message: 'Your card was declined.',
    });
  });

  it('gives a failure without a message a plain one', () => {
    const parsed = parseApplePayPageMessage({ type: 'APPLE_PAY_RESULT', ok: false });
    expect(parsed).toMatchObject({ ok: false });
    expect(parsed && 'message' in parsed && parsed.message).toBeTruthy();
  });

  it.each([null, { type: 'APPLE_PAY_RESULT' }, { type: 'NOPE' }])(
    'ignores anything else (%j)',
    (data) => {
      expect(parseApplePayPageMessage(data)).toBeUndefined();
    }
  );
});
