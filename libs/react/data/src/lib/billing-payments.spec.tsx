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

import { invoicesApi } from '@maple/ts/firebase/api-contract';
import { queryWrapper } from './testing/query-wrapper';
import { useInvoices } from './useInvoices';
import { useLessonBilling } from './useLessonBilling';
import { useSquareCardCandidates } from './useSquareCardCandidates';

const day = new Date('2026-06-02T00:00:00.000Z');
/** The kind of error a read would retry once. */
const unavailable = () =>
  Object.assign(new Error('Square did not answer'), { code: 'functions/unavailable' });
/** What the server sends: dates as text, with a list of where they are. */
const respond = (data: () => unknown) =>
  vi.fn(async (_request?: unknown) => ({ data: invoicesApi.wire.encode(data()) }));

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.calls = {};
});
afterEach(() => vi.restoreAllMocks());

describe('useLessonBilling', () => {
  let charges: { id: string; status: string }[];
  beforeEach(() => {
    charges = [{ id: 'chg-1', status: 'scheduled' }];
    mocks.calls.getLessonBilling = respond(() => ({
      rules: [],
      rateByLength: { '30-min': 3500 },
      charges: charges.map((c) => ({ ...c, dueAt: day, createdAt: day, updatedAt: day })),
    }));
  });
  const open = async () => {
    const view = renderHook(() => useLessonBilling('s-1'), { wrapper: queryWrapper().wrapper });
    await waitFor(() => expect(view.result.current.billingState.status).toBe('success'));
    return view.result;
  };
  const shown = (state: { status: string; data?: { charges: { id: string; status: string }[] } }) =>
    state.status === 'success'
      ? state.data?.charges.map((c) => `${c.id}:${c.status}`)
      : state.status;
  const reads = () => mocks.calls.getLessonBilling.mock.calls.length;

  it('charges once, for the amount agreed, and resolves with billing reloaded', async () => {
    const result = await open();
    let finish!: () => void;
    mocks.calls.chargeLessonsNow = vi.fn(async (_request: unknown) => {
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      charges = [...charges, { id: 'chg-2', status: 'paid' }];
      return { data: {} };
    });
    let charging!: Promise<string | null>;
    act(() => {
      charging = result.current.chargeNow({ studentId: 's-1', lessonIds: ['a', 'b'], amountCents: 7000 });
    });
    expect(result.current.pendingId).toBe('s-1');
    expect(shown(result.current.billingState)).toEqual(['chg-1:scheduled']);
    await act(async () => {
      finish();
      expect(await charging).toBeNull();
    });
    await waitFor(() =>
      expect(shown(result.current.billingState)).toEqual(['chg-1:scheduled', 'chg-2:paid'])
    );
    expect(mocks.calls.chargeLessonsNow).toHaveBeenCalledTimes(1);
    expect(mocks.calls.chargeLessonsNow.mock.calls[0][0]).toMatchObject({
      studentId: 's-1',
      lessonIds: ['a', 'b'],
      expectedAmountCents: 7000,
    });
    expect(result.current.pendingId).toBeNull();
  });

  it('a decline is sent once, and billing reloads so the page knows what it now holds', async () => {
    const result = await open();
    mocks.calls.chargeLessonsNow = vi.fn().mockRejectedValue(unavailable());
    const before = reads();
    const message = await act(() =>
      result.current.chargeNow({ studentId: 's-1', lessonIds: ['a'], amountCents: 3500 })
    );
    expect(message).toBe('Square did not answer');
    expect(result.current.actionError).toBe('Square did not answer');
    expect(mocks.calls.chargeLessonsNow).toHaveBeenCalledTimes(1);
    expect(reads()).toBe(before + 1);
  });

  it('money that moved is never reported as failed because the reload failed', async () => {
    const result = await open();
    mocks.calls.chargeLessonsNow = respond(() => ({}));
    mocks.calls.getLessonBilling = vi.fn().mockRejectedValue(new Error('offline'));
    const message = await act(() =>
      result.current.chargeNow({ studentId: 's-1', lessonIds: ['a'], amountCents: 3500 })
    );
    expect(message).toBeNull();
    // Nor are the old charges left up as if they were current.
    await waitFor(() => expect(result.current.billingState.status).toBe('error'));
  });

  it('a charge that could not be stopped shows where it got to', async () => {
    const result = await open();
    mocks.calls.updateLessonScheduledCharge = vi.fn(async () => {
      charges = [{ id: 'chg-1', status: 'paid' }];
      throw new Error('That charge was already taken');
    });
    const message = await act(() => result.current.stopCharge('chg-1', 'waived', 'Comped'));
    expect(message).toBe('That charge was already taken');
    expect(mocks.calls.updateLessonScheduledCharge).toHaveBeenCalledWith({
      id: 'chg-1',
      status: 'waived',
      waivedReason: 'Comped',
    });
    expect(result.current.actionError).toBe('That charge was already taken');
    await waitFor(() => expect(shown(result.current.billingState)).toEqual(['chg-1:paid']));
  });

  it('a preview reloads nothing; a run that breaks off part way does', async () => {
    const result = await open();
    mocks.calls.triggerLessonBilling = respond(() => ({ dryRun: true }));
    const before = reads();
    await act(() => result.current.runBilling({ dryRun: true }));
    expect(mocks.calls.triggerLessonBilling).toHaveBeenCalledWith({ dryRun: true });
    expect(reads()).toBe(before);

    mocks.calls.triggerLessonBilling = vi.fn().mockRejectedValue(unavailable());
    const outcome = await act(() => result.current.runBilling({ dryRun: false }));
    expect(outcome).toBeNull();
    expect(mocks.calls.triggerLessonBilling).toHaveBeenCalledTimes(1);
    expect(reads()).toBe(before + 1);
  });

  it('a refused rule reaches the form; a saved one reloads', async () => {
    const result = await open();
    mocks.calls.saveLessonBillingRule = vi.fn().mockRejectedValue(new Error('Pick a day'));
    expect(await act(() => result.current.saveRule({} as never))).toBe('Pick a day');
    mocks.calls.saveLessonBillingRule = respond(() => ({}));
    const before = reads();
    expect(await act(() => result.current.saveRule({} as never))).toBeNull();
    expect(reads()).toBe(before + 1);
  });
});

describe('useInvoices', () => {
  const invoice = (id: string, status: string) => ({
    id, status, lineItems: [], createdAt: day, updatedAt: day,
  });
  const open = async () => {
    mocks.calls.getInvoices = respond(() => ({
      invoices: [invoice('b', 'sent'), invoice('a', 'draft')],
    }));
    const view = renderHook(() => useInvoices({ studentId: 's-1' }), {
      wrapper: queryWrapper().wrapper,
    });
    await waitFor(() => expect(view.result.current.invoicesState.status).toBe('success'));
    return view.result;
  };
  const shown = (state: { status: string; data?: { id: string; status: string }[] }) =>
    state.status === 'success' ? state.data?.map((i) => `${i.id}:${i.status}`) : state.status;

  it('shows each saved invoice as the server returned it, newest first', async () => {
    const result = await open();
    mocks.calls.createInvoice = respond(() => ({ invoice: invoice('c', 'sent') }));
    mocks.calls.updateInvoice = respond(() => ({ invoice: invoice('b', 'void') }));
    mocks.calls.recordInvoicePayment = respond(() => ({ invoice: invoice('c', 'paid') }));
    mocks.calls.deleteInvoice = respond(() => ({ success: true }));

    const created = await act(() => result.current.createInvoice({} as never));
    expect(created.createdAt).toBeInstanceOf(Date);
    await act(() => result.current.updateInvoice({ id: 'b', status: 'void' } as never));
    await act(() => result.current.recordPayment({ id: 'c', source: 'venmo-manual' }));
    await act(() => result.current.deleteInvoice('a'));
    await waitFor(() =>
      expect(shown(result.current.invoicesState)).toEqual(['c:paid', 'b:void'])
    );
    expect(mocks.calls.recordInvoicePayment).toHaveBeenCalledWith({ id: 'c', source: 'venmo-manual' });
  });

  it.each([
    ['createInvoice', (h: ReturnType<typeof useInvoices>) => h.createInvoice({} as never)],
    ['updateInvoice', (h: ReturnType<typeof useInvoices>) => h.updateInvoice({ id: 'a' } as never)],
    ['recordInvoicePayment', (h: ReturnType<typeof useInvoices>) => h.recordPayment({ id: 'b', source: 'admin-manual' })],
    ['deleteInvoice', (h: ReturnType<typeof useInvoices>) => h.deleteInvoice('a')],
  ] as const)('a failed %s is sent once, reaches the caller and changes nothing', async (name, run) => {
    const result = await open();
    mocks.calls[name] = vi.fn().mockRejectedValue(unavailable());
    await act(async () => {
      await expect(run(result.current)).rejects.toThrow('Square did not answer');
    });
    expect(mocks.calls[name]).toHaveBeenCalledTimes(1);
    expect(shown(result.current.invoicesState)).toEqual(['b:sent', 'a:draft']);
  });
});

describe('useSquareCardCandidates', () => {
  it('linking a card returns the student and reloads who each card belongs to', async () => {
    let linkedTo = {};
    mocks.calls.getSquareCardCandidates = respond(() => ({ cards: [{ cardId: 'card' }], linkedTo }));
    const { result } = renderHook(() => useSquareCardCandidates(), {
      wrapper: queryWrapper().wrapper,
    });
    await waitFor(() => expect(result.current.cardsState.status).toBe('success'));
    mocks.calls.updateStudentSquareCard = vi.fn(async () => {
      linkedTo = { card: { id: 's-1', name: 'Ash Test' } };
      return { data: { student: { id: 's-1' } } };
    });
    expect(await act(() => result.current.setStudentCard('s-1', 'card'))).toEqual({ id: 's-1' });
    await waitFor(() => {
      const state = result.current.cardsState;
      expect(state.status === 'success' && state.data.linkedTo).toEqual(linkedTo);
    });
  });

  it('says when a card could not be linked, and hands back no student', async () => {
    mocks.calls.getSquareCardCandidates = respond(() => ({}));
    mocks.calls.updateStudentSquareCard = vi.fn().mockRejectedValue(new Error('Linked to another family'));
    const { result } = renderHook(() => useSquareCardCandidates(), {
      wrapper: queryWrapper().wrapper,
    });
    expect(await act(() => result.current.setStudentCard('s-1', null))).toBeUndefined();
    expect(result.current.linkError).toBe('Linked to another family');
    expect(result.current.isSaving).toBe(false);
  });
});
