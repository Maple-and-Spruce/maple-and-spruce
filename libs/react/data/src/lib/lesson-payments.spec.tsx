// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  routes: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock('firebase/functions', () => ({
  httpsCallable: (_functions: unknown, name: string) => mocks.routes[name],
  httpsCallableFromURL: (_functions: unknown, url: string) => mocks.routes[url],
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => ({}),
  routerCallableUrl: (router: string, name: string) => `${router}/${name}`,
}));

import { lessonsApi } from '@maple/ts/firebase/api-contract';
import { queryWrapper } from './testing/query-wrapper';
import { useLessons } from './useLessons';
import { useLessonBlocks } from './useLessonBlocks';
import { useMyDay } from './useMyDay';

const lesson = (id: string, day: number, more = {}) => ({
  id,
  status: 'scheduled',
  scheduledAt: new Date(`2026-06-${String(day).padStart(2, '0')}T21:00:00.000Z`),
  createdAt: new Date('2026-06-01T00:00:00.000Z'),
  updatedAt: new Date('2026-06-01T00:00:00.000Z'),
  ...more,
});
/** What the server sends: dates as text, with a list of where they are. */
const sent = (data: unknown) => ({ data: lessonsApi.wire.encode(data) });
const respond = (data: () => unknown) => vi.fn(async (_request?: unknown) => sent(data()));
/** A call that waits until it is told how to end. */
const held = () => {
  let settle!: { resolve: (data: unknown) => void; reject: (error: Error) => void };
  const call = vi.fn(
    (_request?: unknown) =>
      new Promise((resolve, reject) => {
        settle = { resolve: (data) => resolve(sent(data)), reject };
      })
  );
  return { call, resolve: (d: unknown) => settle.resolve(d), reject: (e: Error) => settle.reject(e) };
};
const shown = (state: { status: string; data?: { id: string }[] }) =>
  state.status === 'success' ? state.data?.map((l) => l.id) : state.status;

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('useLessons', () => {
  let stored: ReturnType<typeof lesson>[];
  const save = (changed: ReturnType<typeof lesson>[]) => {
    const ids = changed.map((l) => l.id);
    stored = [...stored.filter((l) => !ids.includes(l.id)), ...changed];
  };
  beforeEach(() => {
    stored = [lesson('second', 9), lesson('first', 2)];
    mocks.routes = { 'lessons/getLessons': respond(() => ({ lessons: stored })) };
  });
  const open = async () => {
    const view = renderHook(() => useLessons({ studentId: 's-1' }), {
      wrapper: queryWrapper().wrapper,
    });
    await waitFor(() => expect(shown(view.result.current.lessonsState)).toEqual(['first', 'second']));
    return view.result;
  };

  it('moving a payment sends one request and shows both lessons once it is done', async () => {
    const result = await open();
    const server = held();
    mocks.routes['lessons/rescheduleLessonWithCredit'] = server.call;
    const input = { lessonId: 'first', scheduledAt: new Date('2026-06-16T21:00:00.000Z') };
    let moving!: Promise<unknown>;
    act(() => {
      moving = result.current.rescheduleLessonWithCredit(input as never);
    });
    // Nothing changes on screen until the server says so.
    expect(shown(result.current.lessonsState)).toEqual(['first', 'second']);

    const cancelled = lesson('first', 2, { status: 'cancelled' });
    const replacement = lesson('new', 16, { creditForLessonId: 'first' });
    save([cancelled, replacement]);
    await act(async () => {
      server.resolve({ cancelled, replacement });
      await moving;
    });
    await waitFor(() =>
      expect(shown(result.current.lessonsState)).toEqual(['first', 'second', 'new'])
    );
    const state = result.current.lessonsState;
    expect(state.status === 'success' && state.data[0].status).toBe('cancelled');
    expect(server.call).toHaveBeenCalledTimes(1);
    expect(server.call).toHaveBeenCalledWith(lessonsApi.wire.encode(input));
  });

  it('a refused move is not retried, reaches the caller, and changes nothing', async () => {
    const result = await open();
    // The kind of error a read would retry once.
    const refusal = Object.assign(new Error('unavailable'), { code: 'functions/unavailable' });
    mocks.routes['lessons/rescheduleLessonWithCredit'] = vi.fn().mockRejectedValue(refusal);
    await act(async () => {
      await expect(
        result.current.rescheduleLessonWithCredit({ lessonId: 'first' } as never)
      ).rejects.toThrow('unavailable');
    });
    expect(mocks.routes['lessons/rescheduleLessonWithCredit']).toHaveBeenCalledTimes(1);
    expect(shown(result.current.lessonsState)).toEqual(['first', 'second']);
  });

  it('booking, moving, pushing back and deleting each show what the server saved', async () => {
    const result = await open();
    mocks.routes['lessons/createLesson'] = respond(() => {
      save([lesson('one', 5)]);
      return { lesson: lesson('one', 5) };
    });
    mocks.routes['lessons/createLessonSeries'] = respond(() => {
      save([lesson('two', 20), lesson('three', 12)]);
      return { lessons: [lesson('two', 20), lesson('three', 12)], seriesId: 'series' };
    });
    mocks.routes['lessons/updateLesson'] = respond(() => {
      save([lesson('one', 27)]);
      return { lesson: lesson('one', 27) };
    });
    mocks.routes['lessons/pushLessonsBack'] = respond(() => {
      save([lesson('second', 16)]);
      return { lessons: [lesson('second', 16)] };
    });
    mocks.routes['lessons/deleteLesson'] = respond(() => {
      stored = stored.filter((l) => l.id !== 'first');
      return { success: true };
    });
    const order = () => shown(result.current.lessonsState);

    await act(() => result.current.createLesson({} as never));
    await waitFor(() => expect(order()).toEqual(['first', 'one', 'second']));
    const series = await act(() => result.current.createLessonSeries({} as never));
    expect(series.lessons.map((l) => l.id)).toEqual(['two', 'three']);
    expect(series.lessons[0].scheduledAt).toBeInstanceOf(Date);
    await waitFor(() => expect(order()).toEqual(['first', 'one', 'second', 'three', 'two']));
    await act(() => result.current.updateLesson({ id: 'one' } as never));
    await waitFor(() => expect(order()).toEqual(['first', 'second', 'three', 'two', 'one']));
    await act(() => result.current.pushLessonsBack('second'));
    expect(mocks.routes['lessons/pushLessonsBack']).toHaveBeenCalledWith({ lessonId: 'second', weeks: 1 });
    await waitFor(() => expect(order()).toEqual(['first', 'three', 'second', 'two', 'one']));
    await act(() => result.current.deleteLesson('first'));
    await waitFor(() => expect(order()).toEqual(['three', 'second', 'two', 'one']));
  });

  it('booking refreshes the teaching blocks, since it can add one', async () => {
    const blocks = respond(() => ({ blocks: [] }));
    mocks.routes['lessons/getLessonBlocks'] = blocks;
    mocks.routes['lessons/createLesson'] = respond(() => ({ lesson: lesson('one', 5) }));
    const { result } = renderHook(() => ({ lessons: useLessons(), blocks: useLessonBlocks() }), {
      wrapper: queryWrapper().wrapper,
    });
    await waitFor(() => expect(result.current.blocks.lessonBlocksState.status).toBe('success'));
    await act(() => result.current.lessons.createLesson({} as never));
    await waitFor(() => expect(blocks).toHaveBeenCalledTimes(2));
  });

  it('coming back waits for the server instead of showing remembered lessons', async () => {
    const { wrapper } = queryWrapper();
    const first = renderHook(() => useLessons({ studentId: 's-1' }), { wrapper });
    await waitFor(() => expect(first.result.current.lessonsState.status).toBe('success'));
    first.unmount();
    const server = held();
    mocks.routes['lessons/getLessons'] = server.call;
    const back = renderHook(() => useLessons({ studentId: 's-1' }), { wrapper });
    await waitFor(() => expect(server.call).toHaveBeenCalled());
    expect(back.result.current.lessonsState.status).toBe('loading');
    await act(async () => server.resolve({ lessons: [lesson('second', 9)] }));
    await waitFor(() => expect(shown(back.result.current.lessonsState)).toEqual(['second']));
  });
});

describe('useMyDay', () => {
  let status: string;
  beforeEach(() => {
    status = 'sent';
    mocks.routes = {
      'lessons/getMyDayLessons': respond(() => ({ lessons: [{ invoice: { status } }] })),
    };
  });
  const open = async () => {
    const view = renderHook(() => useMyDay(), { wrapper: queryWrapper().wrapper });
    await waitFor(() => expect(view.result.current.dayState.status).toBe('success'));
    return view.result;
  };
  const invoiceStatus = (state: { status: string; data?: unknown }) =>
    state.status === 'success'
      ? (state.data as { lessons: { invoice: { status: string } }[] }).lessons[0].invoice.status
      : state.status;

  it('shows paid only after the server has recorded it, and records it once', async () => {
    const result = await open();
    const server = held();
    mocks.routes['invoices/recordInvoicePayment'] = server.call;
    let recording!: Promise<void>;
    act(() => {
      recording = result.current.recordPayment('inv-1', 'venmo-manual');
    });
    expect(invoiceStatus(result.current.dayState)).toBe('sent');
    status = 'paid';
    await act(async () => {
      server.resolve({});
      await recording;
    });
    await waitFor(() => expect(invoiceStatus(result.current.dayState)).toBe('paid'));
    expect(server.call).toHaveBeenCalledTimes(1);
    expect(server.call).toHaveBeenCalledWith({ id: 'inv-1', source: 'venmo-manual' });
  });

  it('a payment that fails to record stays due and is not retried', async () => {
    const result = await open();
    const refusal = Object.assign(new Error('unavailable'), { code: 'functions/unavailable' });
    mocks.routes['invoices/recordInvoicePayment'] = vi.fn().mockRejectedValue(refusal);
    await act(async () => {
      await expect(result.current.recordPayment('inv-1', 'admin-manual')).rejects.toThrow();
    });
    expect(mocks.routes['invoices/recordInvoicePayment']).toHaveBeenCalledTimes(1);
    expect(invoiceStatus(result.current.dayState)).toBe('sent');
  });

  it('is an error, not the old "due", when it cannot reload after a payment', async () => {
    const result = await open();
    mocks.routes['invoices/recordInvoicePayment'] = respond(() => ({}));
    mocks.routes['lessons/getMyDayLessons'] = vi.fn().mockRejectedValue(new Error('offline'));
    await act(() => result.current.recordPayment('inv-1', 'venmo-manual'));
    await waitFor(() => expect(result.current.dayState.status).toBe('error'));
  });
});
