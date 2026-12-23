// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  calls: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock('firebase/functions', () => ({
  httpsCallable: (_functions: unknown, name: string) => mocks.calls[name],
  httpsCallableFromURL: (_functions: unknown, url: string) => mocks.calls[url],
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => ({}),
  routerCallableUrl: (_router: string, name: string) => name,
}));

import { queryWrapper } from './testing/query-wrapper';
import { useCraftClubMembers } from './useCraftClubMembers';
import { useCertificateBatch, useGiftCard, useGiftCards } from './useGiftCards';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.calls = {};
});
afterEach(() => vi.restoreAllMocks());

/** Answers each card only when told to. */
function heldCards() {
  const answer: Record<string, (balanceCents: number) => void> = {};
  mocks.calls.getGiftCard = vi.fn(
    ({ id }: { id: string }) =>
      new Promise((resolve) => {
        answer[id] = (balanceCents) =>
          resolve({ data: { card: { id, balanceCents }, activities: [] } });
      })
  );
  return answer;
}
const card = (state: { status: string; data?: unknown }) =>
  state.status === 'success'
    ? (state.data as { card: { id: string; balanceCents: number } }).card
    : state.status;

describe('a gift card and its refund button', () => {
  it('a slow answer about one card never appears under another', async () => {
    const answer = heldCards();
    const { result, rerender } = renderHook(({ id }) => useGiftCard(id), {
      initialProps: { id: 'first' },
      wrapper: queryWrapper().wrapper,
    });
    await waitFor(() => expect(answer.first).toBeDefined());
    rerender({ id: 'second' });
    await waitFor(() => expect(answer.second).toBeDefined());
    await act(async () => answer.second(500));
    await act(async () => answer.first(9900));
    await waitFor(() =>
      expect(card(result.current.giftCardState)).toEqual({ id: 'second', balanceCents: 500 })
    );
  });

  it('takes the old balance down while it reloads after a refund', async () => {
    const answer = heldCards();
    const { result } = renderHook(() => useGiftCard('gc'), { wrapper: queryWrapper().wrapper });
    await waitFor(() => expect(answer.gc).toBeDefined());
    await act(async () => answer.gc(2500));
    await waitFor(() => expect(card(result.current.giftCardState)).toMatchObject({ balanceCents: 2500 }));

    let reloading!: Promise<void>;
    act(() => {
      reloading = result.current.reloadGiftCard('gc');
    });
    await waitFor(() => expect(result.current.giftCardState.status).toBe('loading'));
    await act(async () => {
      answer.gc(0);
      await reloading;
    });
    await waitFor(() => expect(card(result.current.giftCardState)).toMatchObject({ balanceCents: 0 }));
  });

  it('loads nothing until a card is picked, and asks again each time it is', async () => {
    mocks.calls.getGiftCard = vi.fn(async () => ({ data: { card: { id: 'gc' }, activities: [] } }));
    const { result, rerender } = renderHook(({ id }) => useGiftCard(id), {
      initialProps: { id: null as string | null },
      wrapper: queryWrapper().wrapper,
    });
    expect(result.current.giftCardState).toEqual({ status: 'idle' });
    expect(mocks.calls.getGiftCard).not.toHaveBeenCalled();
    for (const times of [1, 2]) {
      rerender({ id: 'gc' });
      await waitFor(() => expect(result.current.giftCardState.status).toBe('success'));
      expect(mocks.calls.getGiftCard).toHaveBeenCalledTimes(times);
      rerender({ id: null });
      // Dropped once closed, which happens just after.
      await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
    }
  });
});

describe('gift card codes spend like cash', () => {
  it('are never kept in the shared cache', async () => {
    mocks.calls.getGiftCards = vi.fn(async () => ({ data: { cards: [] } }));
    mocks.calls.revealGiftCardCode = vi.fn(async () => ({ data: { code: 'SECRET-1' } }));
    mocks.calls.getCertificateBatch = vi.fn(async () => ({
      data: { batchId: 'b', certificates: [{ code: 'SECRET-2' }] },
    }));
    const { client, wrapper } = queryWrapper();
    const cached = () =>
      JSON.stringify(client.getQueryCache().getAll().map((q) => q.state.data));

    const cards = renderHook(() => useGiftCards(), { wrapper });
    await waitFor(() => expect(cards.result.current.giftCardsState.status).toBe('success'));
    await act(() => cards.result.current.revealGiftCardCode('gc'));
    expect(cached()).not.toContain('SECRET-1');

    const batch = renderHook(() => useCertificateBatch('b'), { wrapper });
    await waitFor(() => expect(batch.result.current.batchState.status).toBe('success'));
    batch.unmount();
    await waitFor(() => expect(cached()).not.toContain('SECRET-2'));
  });
});

it('a failed gift card refund or replacement is sent once, never retried', async () => {
  const refusal = Object.assign(new Error('unavailable'), { code: 'functions/unavailable' });
  mocks.calls.getGiftCards = vi.fn(async () => ({ data: { cards: [] } }));
  mocks.calls.closeGiftCard = vi.fn().mockRejectedValue(refusal);
  mocks.calls.replaceGiftCard = vi.fn().mockRejectedValue(refusal);
  const { result } = renderHook(() => useGiftCards(), { wrapper: queryWrapper().wrapper });
  await expect(
    result.current.closeGiftCard({ giftCardId: 'gc', mode: 'refund' })
  ).rejects.toThrow('unavailable');
  await expect(
    result.current.replaceGiftCard({ giftCardId: 'gc', idempotencyKey: 'k' })
  ).rejects.toThrow('unavailable');
  expect(mocks.calls.closeGiftCard).toHaveBeenCalledTimes(1);
  expect(mocks.calls.replaceGiftCard).toHaveBeenCalledTimes(1);
});

describe('useCraftClubMembers', () => {
  const rows = (state: { status: string; data?: { id: string; status: string }[] }) =>
    state.status === 'success' ? state.data?.map((m) => `${m.id}:${m.status}`) : state.status;
  const open = async (status?: string) => {
    mocks.calls.getCraftClubMembers = vi.fn(async () => ({
      data: { members: [{ id: 'a', status: 'active' }, { id: 'b', status: 'active' }] },
    }));
    const view = renderHook(() => useCraftClubMembers({ status: status as never }), {
      wrapper: queryWrapper().wrapper,
    });
    await waitFor(() => expect(rows(view.result.current.membersState)).toHaveLength(2));
    return view.result;
  };

  it.each([
    ['pause', 'adminPauseCraftClubSubscription', 'paused'],
    ['resume', 'adminResumeCraftClubSubscription', 'active'],
    ['cancel', 'adminCancelCraftClubSubscription', 'cancelled'],
  ] as const)('%s asks the server once and shows its answer, filter or not', async (action, name, status) => {
    const result = await open('active');
    mocks.calls[name] = vi.fn(async ({ id }) => ({ data: { member: { id, status } } }));
    await act(() => result.current.subscriptionAction(action, 'a'));
    await waitFor(() =>
      expect(rows(result.current.membersState)).toEqual([`a:${status}`, 'b:active'])
    );
    expect(mocks.calls[name]).toHaveBeenCalledTimes(1);
    expect(mocks.calls[name]).toHaveBeenCalledWith({ id: 'a' });
    expect(mocks.calls.getCraftClubMembers).toHaveBeenCalledTimes(1);
  });

  it('a change made under a filter reaches the full list at once', async () => {
    mocks.calls.getCraftClubMembers = vi.fn(async () => ({
      data: { members: [{ id: 'a', status: 'active' }, { id: 'b', status: 'active' }] },
    }));
    const { result } = renderHook(
      () => ({ all: useCraftClubMembers(), filtered: useCraftClubMembers({ status: 'active' }) }),
      { wrapper: queryWrapper().wrapper }
    );
    await waitFor(() => expect(rows(result.current.all.membersState)).toHaveLength(2));
    await waitFor(() => expect(rows(result.current.filtered.membersState)).toHaveLength(2));

    // The reload never answers, so only the saved row can explain the change.
    mocks.calls.getCraftClubMembers.mockImplementation(() => new Promise(() => undefined));
    mocks.calls.adminPauseCraftClubSubscription = vi.fn(async ({ id }) => ({
      data: { member: { id, status: 'paused' } },
    }));
    await act(() => result.current.filtered.subscriptionAction('pause', 'a'));
    await waitFor(() =>
      expect(rows(result.current.all.membersState)).toEqual(['a:paused', 'b:active'])
    );
    // Only the full list reloads: the filtered one keeps the row just changed.
    expect(mocks.calls.getCraftClubMembers).toHaveBeenCalledTimes(3);
    expect(mocks.calls.getCraftClubMembers).toHaveBeenLastCalledWith({ status: undefined });
  });

  it('a cancel that fails is not shown as cancelled and is not retried', async () => {
    const result = await open();
    mocks.calls.adminCancelCraftClubSubscription = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('unavailable'), { code: 'functions/unavailable' }));
    await act(async () => {
      await expect(result.current.subscriptionAction('cancel', 'a')).rejects.toThrow('unavailable');
    });
    expect(mocks.calls.adminCancelCraftClubSubscription).toHaveBeenCalledTimes(1);
    expect(rows(result.current.membersState)).toEqual(['a:active', 'b:active']);
  });

  it('approving adds someone new, or updates the one already asking', async () => {
    const result = await open();
    mocks.calls.approveCraftClubMember = vi.fn(async ({ email }) => ({
      data: { member: { id: email, status: 'approved' } },
    }));
    await act(() => result.current.approveMember({ email: 'new' }));
    await act(() => result.current.approveMember({ email: 'b' }));
    await waitFor(() =>
      expect(rows(result.current.membersState)).toEqual(['new:approved', 'a:active', 'b:approved'])
    );
  });
});
