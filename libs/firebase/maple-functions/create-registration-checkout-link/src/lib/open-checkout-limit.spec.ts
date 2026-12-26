import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ hit: vi.fn(), release: vi.fn() }));
vi.mock('@maple/firebase/database', () => ({ RequestThrottleRepository: mocks }));
vi.mock('@maple/firebase/functions', () => ({ hashThrottleKey: (v: string) => `h(${v})` }));

import {
  OPEN_CHECKOUT_LIMIT,
  TOO_MANY_CHECKOUTS_MESSAGE,
  withinOpenCheckoutLimit,
} from './open-checkout-limit';

const visitor = { trustedIp: '192.0.2.10' };

describe('withinOpenCheckoutLimit', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.hit.mockResolvedValue({ allowed: true, count: 1 });
    mocks.release.mockResolvedValue(undefined);
  });

  it('counts a checkout that starts', async () => {
    await expect(withinOpenCheckoutLimit(visitor, async () => 'link')).resolves.toBe('link');
    expect(mocks.hit).toHaveBeenCalledWith(
      'hostedCheckout:ip:h(192.0.2.10)',
      OPEN_CHECKOUT_LIMIT.limit,
      OPEN_CHECKOUT_LIMIT.windowSeconds,
      expect.any(Number)
    );
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it('gives the count back, in the same window, when the checkout fails', async () => {
    const full = new Error('This class is full');
    await expect(
      withinOpenCheckoutLimit(visitor, () => Promise.reject(full))
    ).rejects.toBe(full);
    expect(mocks.release).toHaveBeenCalledWith(
      'hostedCheckout:ip:h(192.0.2.10)',
      OPEN_CHECKOUT_LIMIT.windowSeconds,
      mocks.hit.mock.calls[0][3]
    );
  });

  it('keeps the real error when giving the count back fails', async () => {
    mocks.release.mockRejectedValue(new Error('firestore down'));
    const full = new Error('This class is full');
    await expect(
      withinOpenCheckoutLimit(visitor, () => Promise.reject(full))
    ).rejects.toBe(full);
  });

  it('refuses past the limit without holding a seat', async () => {
    mocks.hit.mockResolvedValue({ allowed: false, count: 4 });
    const start = vi.fn();
    await expect(withinOpenCheckoutLimit(visitor, start)).rejects.toMatchObject({
      code: 'resource-exhausted',
      message: TOO_MANY_CHECKOUTS_MESSAGE,
    });
    expect(start).not.toHaveBeenCalled();
  });

  it('lets the family through when the counter is unavailable', async () => {
    mocks.hit.mockRejectedValue(new Error('firestore down'));
    await expect(withinOpenCheckoutLimit(visitor, async () => 'link')).resolves.toBe('link');
  });

  it('does not count without an address', async () => {
    await withinOpenCheckoutLimit({}, async () => 'link');
    expect(mocks.hit).not.toHaveBeenCalled();
  });
});
