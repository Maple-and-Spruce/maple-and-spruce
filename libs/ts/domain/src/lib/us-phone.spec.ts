import { describe, expect, it } from 'vitest';
import { toUsPhoneE164 } from './us-phone';

describe('toUsPhoneE164', () => {
  it.each([
    ['(304) 555-0123', '+13045550123'],
    ['304-555-0123', '+13045550123'],
    ['+1 304 555 0123', '+13045550123'],
    ['13045550123', '+13045550123'],
  ])('reads %s', (given, expected) => {
    expect(toUsPhoneE164(given)).toBe(expected);
  });

  // customer-pii-check-ignore: deliberately impossible numbers
  it.each([undefined, null, '', '555-0123', '(104) 555-0123', '304 155 0123'])(
    'refuses %s',
    (given) => {
      expect(toUsPhoneE164(given)).toBeUndefined();
    }
  );
});
