import { describe, expect, it } from 'vitest';
import {
  giftSeatPrintUrl,
  giftSeatTokenMatches,
  makeGiftSeatPrintToken,
  parseGiftSeatToken,
} from './registration-gift.utility';

describe('gift seat print link', () => {
  it('goes to the admin app, with the secret after # so no server logs it', () => {
    const secret = makeGiftSeatPrintToken();
    const url = giftSeatPrintUrl(
      'http://localhost:3000, https://admin.example.com, https://www.example.com',
      'reg-1',
      secret
    );
    expect(url).toBe(`https://admin.example.com/gift-seat#reg-1.${secret}`);
    expect(parseGiftSeatToken(new URL(url as string).hash.slice(1))).toEqual({
      registrationId: 'reg-1',
      printToken: secret,
    });
  });

  it('makes a different secret every time', () => {
    expect(makeGiftSeatPrintToken()).not.toBe(makeGiftSeatPrintToken());
  });

  it('makes no link without an https origin or a secret', () => {
    expect(giftSeatPrintUrl('http://localhost:3000', 'reg-1', 'secret')).toBeUndefined();
    expect(giftSeatPrintUrl('https://admin.example.com', 'reg-1', undefined)).toBeUndefined();
  });

  it.each([undefined, 5, '', 'reg-1', 'reg-1.short', 'a/b.secretsecretsecretsecret'])(
    'refuses a malformed token: %s',
    (token) => expect(parseGiftSeatToken(token)).toBeUndefined()
  );

  it('matches only the stored secret', () => {
    expect(giftSeatTokenMatches('abc', 'abc')).toBe(true);
    expect(giftSeatTokenMatches('abd', 'abc')).toBe(false);
    expect(giftSeatTokenMatches('abcd', 'abc')).toBe(false);
    expect(giftSeatTokenMatches('', undefined)).toBe(false);
  });
});
