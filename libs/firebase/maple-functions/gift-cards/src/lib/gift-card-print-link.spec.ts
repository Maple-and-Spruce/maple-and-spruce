import { describe, it, expect, vi, beforeEach } from 'vitest';

const square = vi.hoisted(() => ({
  giftCardsService: { getGiftCardCodeAndState: vi.fn() },
}));
vi.mock('@maple/firebase/square', () => ({
  Square: vi.fn().mockImplementation(function () {
    return square;
  }),
}));

const repos = vi.hoisted(() => ({
  GiftCardPurchaseRepository: { findByGiftCardId: vi.fn() },
  ClassCategoryRepository: { findById: vi.fn() },
}));
vi.mock('@maple/firebase/database', () => repos);

vi.mock('@maple/firebase/functions', () => ({
  throwInvalidArgument: (message: string) => {
    throw Object.assign(new Error(message), { code: 'invalid-argument' });
  },
  throwFailedPrecondition: (message: string) => {
    throw Object.assign(new Error(message), { code: 'failed-precondition' });
  },
}));

import {
  adminAppUrl,
  getPrintableGiftCard,
  giftCardPrintSecretMatches,
  giftCardPrintUrl,
  makeGiftCardPrintToken,
  parseGiftCardPrintToken,
  PRINT_LINK_INVALID_MESSAGE,
} from './gift-card-print-link';

const CODE = 'MAPLE2026482';
const secrets = { SQUARE_ACCESS_TOKEN: 't' };
const strings = { SQUARE_ENV: 'LOCAL', SQUARE_LOCATION_ID: 'LOC-1', SALES_TAX_RATE: '6' };

let logs: string[];
beforeEach(() => {
  vi.clearAllMocks();
  logs = [];
  const capture = (...args: unknown[]) => {
    logs.push(args.map((a) => (a instanceof Error ? a.message : String(a))).join(' '));
  };
  vi.spyOn(console, 'log').mockImplementation(capture);
  vi.spyOn(console, 'warn').mockImplementation(capture);
  vi.spyOn(console, 'error').mockImplementation(capture);
  square.giftCardsService.getGiftCardCodeAndState.mockResolvedValue({ code: CODE, state: 'active' });
});

function recordFor(giftCardId: string, hash: string | undefined, extra = {}) {
  return {
    giftCardId,
    last4: '',
    kind: 'amount',
    valueCents: 5000,
    source: 'online',
    printLinkHash: hash,
    createdAt: new Date(),
    ...extra,
  };
}

describe('print link tokens', () => {
  it('carries the card id and a long random secret, and stores only a hash', () => {
    const { token, hash } = makeGiftCardPrintToken('gftc:abc123');
    const parsed = parseGiftCardPrintToken(token);
    expect(parsed?.giftCardId).toBe('gftc:abc123');
    expect(parsed?.secret.length).toBeGreaterThanOrEqual(32);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(token).not.toContain(hash);
    expect(giftCardPrintSecretMatches(parsed?.secret ?? '', hash)).toBe(true);
  });

  it('makes a different secret every time', () => {
    const a = makeGiftCardPrintToken('gc-1');
    const b = makeGiftCardPrintToken('gc-1');
    expect(a.token).not.toBe(b.token);
    expect(a.hash).not.toBe(b.hash);
  });

  it('refuses a malformed token', () => {
    const slashId = Buffer.from('a/b', 'utf8').toString('base64url');
    for (const bad of [undefined, 42, '', 'no-dot', 'abc.short', '.secretsecretsecretsecret', 'a b.c', `${slashId}.secretsecretsecretsecret`]) {
      expect(parseGiftCardPrintToken(bad)).toBeUndefined();
    }
  });

  it('does not match a wrong secret or a record with no hash', () => {
    const { hash } = makeGiftCardPrintToken('gc-1');
    expect(giftCardPrintSecretMatches('wrong-secret-wrong-secret', hash)).toBe(false);
    expect(giftCardPrintSecretMatches('anything-at-all-here', undefined)).toBe(false);
  });

  it('puts the token after # so it never reaches a server', () => {
    expect(giftCardPrintUrl('https://admin.example.com', 'id.secret')).toBe(
      'https://admin.example.com/gift-card#id.secret'
    );
  });

  it('finds the admin app from ALLOWED_ORIGINS, preferring https', () => {
    expect(adminAppUrl('http://localhost:3000, https://admin.example.com/')).toBe(
      'https://admin.example.com'
    );
    expect(adminAppUrl('http://localhost:3000')).toBe('http://localhost:3000');
    expect(adminAppUrl('')).toBeUndefined();
    expect(adminAppUrl(undefined)).toBeUndefined();
  });
});

describe('getPrintableGiftCard', () => {
  it('returns the card and its code for the right link', async () => {
    const { token, hash } = makeGiftCardPrintToken('gc-1');
    repos.GiftCardPurchaseRepository.findByGiftCardId.mockResolvedValue(recordFor('gc-1', hash));

    const result = await getPrintableGiftCard({ token }, {}, secrets, strings);

    expect(repos.GiftCardPurchaseRepository.findByGiftCardId).toHaveBeenCalledWith('gc-1');
    expect(square.giftCardsService.getGiftCardCodeAndState).toHaveBeenCalledWith('gc-1');
    expect(result).toEqual({
      design: 'stained-glass',
      kind: 'amount',
      valueCents: 5000,
      code: CODE,
    });
  });

  it('includes the class type for a class card', async () => {
    const { token, hash } = makeGiftCardPrintToken('gc-2');
    repos.GiftCardPurchaseRepository.findByGiftCardId.mockResolvedValue(
      recordFor('gc-2', hash, { kind: 'class', valueCents: 7000, className: 'Pottery' })
    );
    const result = await getPrintableGiftCard({ token }, {}, secrets, strings);
    expect(result).toMatchObject({ kind: 'class', className: 'Pottery', valueCents: 7000 });
  });

  it('carries the names and note, and a picture of the kind of class', async () => {
    const { token, hash } = makeGiftCardPrintToken('gc-3');
    repos.GiftCardPurchaseRepository.findByGiftCardId.mockResolvedValue(
      recordFor('gc-3', hash, {
        kind: 'class',
        className: 'Pottery',
        classCategoryId: 'cat-pottery',
        recipientName: 'Olive Thompson',
        buyerName: 'Robin Ashfield',
        message: 'Have fun!',
      })
    );
    repos.ClassCategoryRepository.findById.mockResolvedValue({
      galleryImages: [{ url: 'https://img.example.com/bowl.jpg', alt: 'A bowl' }],
    });
    const result = await getPrintableGiftCard({ token }, {}, secrets, strings);
    expect(result).toMatchObject({
      recipientName: 'Olive Thompson',
      fromName: 'Robin Ashfield',
      message: 'Have fun!',
      imageUrl: 'https://img.example.com/bowl.jpg',
      imageAlt: 'A bowl',
    });
  });

  it('still prints a voucher when the picture cannot be read', async () => {
    const { token, hash } = makeGiftCardPrintToken('gc-4');
    repos.GiftCardPurchaseRepository.findByGiftCardId.mockResolvedValue(
      recordFor('gc-4', hash, { kind: 'class', className: 'Pottery', classCategoryId: 'cat-pottery' })
    );
    repos.ClassCategoryRepository.findById.mockRejectedValue(new Error('offline'));
    const result = await getPrintableGiftCard({ token }, {}, secrets, strings);
    expect(result).toMatchObject({ className: 'Pottery', code: CODE });
    expect(result).not.toHaveProperty('imageUrl');
  });

  it('gives every bad link the same answer and never asks Square', async () => {
    const real = makeGiftCardPrintToken('gc-1');
    const other = makeGiftCardPrintToken('gc-1');
    const cases: Array<[string | undefined, unknown]> = [
      // malformed
      ['not a token', recordFor('gc-1', real.hash)],
      // right card, wrong secret
      [other.token, recordFor('gc-1', real.hash)],
      // a card with no link (any card not printed by its buyer)
      [real.token, recordFor('gc-1', undefined)],
      // no such card
      [real.token, undefined],
    ];
    for (const [token, record] of cases) {
      repos.GiftCardPurchaseRepository.findByGiftCardId.mockResolvedValue(record);
      await expect(
        getPrintableGiftCard({ token: token as string }, {}, secrets, strings)
      ).rejects.toThrow(PRINT_LINK_INVALID_MESSAGE);
    }
    expect(square.giftCardsService.getGiftCardCodeAndState).not.toHaveBeenCalled();
  });

  it('refuses a card that was refunded or turned off', async () => {
    const { token, hash } = makeGiftCardPrintToken('gc-1');
    repos.GiftCardPurchaseRepository.findByGiftCardId.mockResolvedValue(
      recordFor('gc-1', hash, {
        closure: { kind: 'refund', amountCents: 5000, startedAt: '2026-12-01T00:00:00Z' },
      })
    );
    await expect(getPrintableGiftCard({ token }, {}, secrets, strings)).rejects.toThrow(
      /refunded or turned off/
    );
    expect(square.giftCardsService.getGiftCardCodeAndState).not.toHaveBeenCalled();
  });

  it.each(['deactivated', 'blocked', 'pending'])(
    'refuses a card Square has as %s, even with no closure on the record',
    async (state) => {
      const { token, hash } = makeGiftCardPrintToken('gc-1');
      repos.GiftCardPurchaseRepository.findByGiftCardId.mockResolvedValue(recordFor('gc-1', hash));
      square.giftCardsService.getGiftCardCodeAndState.mockResolvedValue({ code: CODE, state });
      await expect(getPrintableGiftCard({ token }, {}, secrets, strings)).rejects.toThrow(
        /refunded or turned off/
      );
      expect(logs.join('\n')).not.toContain(CODE);
    }
  );

  it('never looks up a forged id with a slash in it', async () => {
    const slashId = Buffer.from('giftCardPurchases/x', 'utf8').toString('base64url');
    await expect(
      getPrintableGiftCard({ token: `${slashId}.secretsecretsecretsecret` }, {}, secrets, strings)
    ).rejects.toThrow(PRINT_LINK_INVALID_MESSAGE);
    expect(repos.GiftCardPurchaseRepository.findByGiftCardId).not.toHaveBeenCalled();
  });

  it('answers like a bad link when Square no longer has the card', async () => {
    const { token, hash } = makeGiftCardPrintToken('gc-1');
    repos.GiftCardPurchaseRepository.findByGiftCardId.mockResolvedValue(recordFor('gc-1', hash));
    square.giftCardsService.getGiftCardCodeAndState.mockResolvedValue(undefined);
    await expect(getPrintableGiftCard({ token }, {}, secrets, strings)).rejects.toThrow(
      PRINT_LINK_INVALID_MESSAGE
    );
  });

  it('never logs the code or the link, even when Square fails', async () => {
    const { token, hash } = makeGiftCardPrintToken('gc-1');
    const secret = parseGiftCardPrintToken(token)?.secret ?? 'missing';
    repos.GiftCardPurchaseRepository.findByGiftCardId.mockResolvedValue(recordFor('gc-1', hash));

    await getPrintableGiftCard({ token }, {}, secrets, strings);
    square.giftCardsService.getGiftCardCodeAndState.mockRejectedValue(
      new Error(`Square failed reading ${CODE}`)
    );
    await expect(getPrintableGiftCard({ token }, {}, secrets, strings)).rejects.toThrow(
      'We could not load your gift card'
    );
    await expect(
      getPrintableGiftCard({ token: `${token}x` }, {}, secrets, strings)
    ).rejects.toThrow(PRINT_LINK_INVALID_MESSAGE);

    const all = logs.join('\n');
    expect(all).toContain('gift_card_print_link_opened');
    expect(all).toContain('gift_card_print_link_failed');
    expect(all).toContain('gift_card_print_link_rejected');
    expect(all).not.toContain(CODE);
    expect(all).not.toContain(secret);
    expect(all).not.toContain(hash);
  });
});
