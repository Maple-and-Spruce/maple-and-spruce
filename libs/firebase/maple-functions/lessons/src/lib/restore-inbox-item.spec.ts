import { describe, it, expect, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ restore: vi.fn() }));

vi.mock('@maple/firebase/database', () => ({
  InboxDismissalRepository: { restore: mocks.restore },
}));

import { restoreInboxItem } from './restore-inbox-item';

describe('restoreInboxItem', () => {
  it('puts the key back under its kind', async () => {
    const key = 'waitlist-follow-up:cat-1:1:2';
    expect(await restoreInboxItem({ key })).toEqual({ key });
    expect(mocks.restore).toHaveBeenCalledWith({ key, kind: 'waitlist-follow-up' });
  });
});
