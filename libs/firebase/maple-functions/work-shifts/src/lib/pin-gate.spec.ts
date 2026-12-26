import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  hit: vi.fn(),
  release: vi.fn(),
  isPin: vi.fn(),
}));
vi.mock('@maple/firebase/database', () => ({
  RequestThrottleRepository: { hit: db.hit, release: db.release },
  WorkShiftSettingsRepository: { isPin: db.isPin },
}));
vi.mock('@maple/firebase/functions', () => ({ hashThrottleKey: (v: string) => `h(${v})` }));

import { requirePin } from './pin-gate';

const context = { trustedIp: '203.0.113.7' };

describe('requirePin', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    db.hit.mockResolvedValue({ allowed: true, count: 1 });
    db.isPin.mockResolvedValue(true);
  });

  it('lets the right PIN in and does not count it', async () => {
    await requirePin('482913', context);
    expect(db.hit.mock.calls.map((c) => c[0])).toEqual([
      'workShiftPin:ip:h(203.0.113.7)',
      'workShiftPin:all:all',
    ]);
    expect(db.release.mock.calls.map((c) => c[0])).toEqual(db.hit.mock.calls.map((c) => c[0]));
    // Counted and released in the same window.
    expect(db.release.mock.calls[0][2]).toBe(db.hit.mock.calls[0][3]);
  });

  it('counts a wrong PIN', async () => {
    db.isPin.mockResolvedValue(false);
    await expect(requirePin('000000', context)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(db.hit).toHaveBeenCalledTimes(2);
    expect(db.release).not.toHaveBeenCalled();
  });

  it('refuses without checking the PIN once locked, even the right one', async () => {
    db.hit.mockResolvedValueOnce({ allowed: false, count: 6 });
    await expect(requirePin('482913', context)).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
    expect(db.isPin).not.toHaveBeenCalled();
  });

  it('does not let anyone in when the counter is down', async () => {
    db.hit.mockRejectedValue(new Error('unavailable'));
    await expect(requirePin('482913', context)).rejects.toThrow('unavailable');
    expect(db.isPin).not.toHaveBeenCalled();
  });

  it.each([undefined, 482913, '', 'abc', '1'.repeat(1000)])(
    'refuses %s without counting or hashing it',
    async (pin) => {
      await expect(requirePin(pin, context)).rejects.toMatchObject({ code: 'permission-denied' });
      expect(db.hit).not.toHaveBeenCalled();
    }
  );
});
