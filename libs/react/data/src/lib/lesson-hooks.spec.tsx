// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  routes: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock('firebase/functions', () => ({
  httpsCallableFromURL: (_functions: unknown, url: string) => mocks.routes[url],
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => ({}),
  routerCallableUrl: (router: string, name: string) => `${router}/${name}`,
}));

import { lessonsApi } from '@maple/ts/firebase/api-contract';
import { queryWrapper } from './testing/query-wrapper';
import { useInbox } from './useInbox';
import { useLessonBlocks } from './useLessonBlocks';
import { useLessonInquiries } from './useLessonInquiries';
import { useMyWeek } from './useMyWeek';
import {
  useAllStudentLessonSchedules,
  useStudentLessonSchedules,
} from './useStudentLessonSchedules';
import { useStudents } from './useStudents';
import { useTeacherLessons } from './useTeacherLessons';

const stamps = { createdAt: new Date('2026-06-01T00:00:00.000Z'), updatedAt: new Date('2026-06-01T00:00:00.000Z') };
/** What the server sends: dates as text, with a list of where they are. */
const sent = (data: unknown) => ({ data: lessonsApi.wire.encode(data) });
const answer = <T,>(data: () => T) => vi.fn(async (_request?: unknown) => sent(data()));
const render = <T,>(use: () => T) => renderHook(use, { wrapper: queryWrapper().wrapper });
const ids = (state: { status: string; data?: { id: string }[] }) =>
  state.status === 'success' ? state.data?.map((x) => x.id) : state.status;

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('useStudents', () => {
  it('keeps students by name through each change, and reloads on request', async () => {
    let stored = [{ id: 'w', name: 'Willow Test' }, { id: 'a', name: 'Ash Test' }];
    mocks.routes = {
      'people/getStudents': answer(() => ({ students: stored })),
      'people/createStudent': answer(() => {
        stored = [...stored, { id: 'm', name: 'Maple Test' }];
        return { student: stored[2] };
      }),
      'people/updateStudent': answer(() => {
        stored = stored.map((s) => (s.id === 'a' ? { id: 'a', name: 'Yew Test' } : s));
        return { student: { id: 'a', name: 'Yew Test' } };
      }),
      'people/deleteStudent': answer(() => {
        stored = stored.filter((s) => s.id !== 'm');
        return { success: true };
      }),
    };
    const { result } = render(() => useStudents());
    await waitFor(() => expect(ids(result.current.studentsState)).toEqual(['a', 'w']));
    await act(() => result.current.createStudent({} as never));
    await waitFor(() => expect(ids(result.current.studentsState)).toEqual(['a', 'm', 'w']));
    await act(() => result.current.updateStudent({ id: 'a' } as never));
    await waitFor(() => expect(ids(result.current.studentsState)).toEqual(['m', 'w', 'a']));
    await act(() => result.current.deleteStudent('m'));
    await waitFor(() => expect(ids(result.current.studentsState)).toEqual(['w', 'a']));
    // A card linked on the server shows after a reload.
    stored = [{ id: 'w', name: 'Willow Test' }];
    await act(() => result.current.fetchStudents());
    await waitFor(() => expect(ids(result.current.studentsState)).toEqual(['w']));
  });
});

describe('students where money is taken', () => {
  const at = (lessonRateCents: number) => [{ id: 'a', name: 'Ash Test', lessonRateCents }];
  const rate = (state: { status: string; data?: { lessonRateCents?: number }[] }) =>
    state.status === 'success' ? state.data?.[0].lessonRateCents : state.status;

  it('never shows a remembered rate, only one the server has just given', async () => {
    mocks.routes = { 'people/getStudents': answer(() => ({ students: at(3000) })) };
    const { wrapper } = queryWrapper();
    const list = renderHook(() => useStudents(), { wrapper });
    await waitFor(() => expect(rate(list.result.current.studentsState)).toBe(3000));

    let respond!: () => void;
    mocks.routes['people/getStudents'] = vi.fn(async () => {
      await new Promise<void>((resolve) => {
        respond = resolve;
      });
      return { data: { students: at(4500) } };
    });
    const seen: unknown[] = [];
    const page = renderHook(
      () => {
        const { studentsState } = useStudents({ confirmed: true });
        seen.push(rate(studentsState));
      },
      { wrapper }
    );
    await waitFor(() => expect(respond).toBeDefined());
    expect(new Set(seen)).toEqual(new Set(['loading']));
    await act(async () => respond());
    await waitFor(() => expect(seen.at(-1)).toBe(4500));
    expect(seen).not.toContain(3000);
    page.unmount();
  });

  it('is an error, not the old rate, when the refresh fails, and recovers', async () => {
    mocks.routes = { 'people/getStudents': answer(() => ({ students: at(3000) })) };
    const { result } = render(() => ({
      list: useStudents(),
      page: useStudents({ confirmed: true }),
    }));
    await waitFor(() => expect(rate(result.current.page.studentsState)).toBe(3000));

    mocks.routes['people/getStudents'] = vi.fn().mockRejectedValue(new Error('offline'));
    await act(() => result.current.page.fetchStudents());
    await waitFor(() => expect(rate(result.current.page.studentsState)).toBe('error'));
    expect(rate(result.current.list.studentsState)).toBe(3000);

    mocks.routes['people/getStudents'] = answer(() => ({ students: at(4500) }));
    await act(() => result.current.page.fetchStudents());
    await waitFor(() => expect(rate(result.current.page.studentsState)).toBe(4500));
  });
});

describe('standing schedules', () => {
  const schedule = (id: string, studentId: string) => ({
    id, studentId, startsOn: new Date('2026-06-02T00:00:00.000Z'), ...stamps,
  });
  let stored: ReturnType<typeof schedule>[];
  beforeEach(() => {
    stored = [schedule('one', 's-1'), schedule('two', 's-2')];
    mocks.routes = {
      'lessons/getStudentLessonSchedules': vi.fn(async ({ studentId }) =>
        sent({ schedules: stored.filter((s) => !studentId || s.studentId === studentId) })
      ),
      'lessons/createStudentLessonSchedule': answer(() => {
        stored = [...stored, schedule('new', 's-1')];
        return {};
      }),
      'lessons/updateStudentLessonSchedule': vi.fn().mockRejectedValue(new Error('slot taken')),
    };
  });

  it("a new one shows on the student's page and in the whole-day view", async () => {
    const { result } = render(() => ({
      mine: useStudentLessonSchedules('s-1'),
      all: useAllStudentLessonSchedules(),
    }));
    await waitFor(() => expect(ids(result.current.mine.schedulesState)).toEqual(['one']));
    await act(() => result.current.mine.createSchedule({} as never));
    await waitFor(() => expect(ids(result.current.mine.schedulesState)).toEqual(['one', 'new']));
    await waitFor(() => expect(ids(result.current.all.schedulesState)).toHaveLength(3));
    expect(result.current.mine.pendingId).toBeNull();
    const state = result.current.mine.schedulesState;
    expect(state.status === 'success' && state.data[0].startsOn).toBeInstanceOf(Date);
  });

  it('marks only the one being saved, and frees it when the save is refused', async () => {
    let refuse!: (error: Error) => void;
    mocks.routes['lessons/updateStudentLessonSchedule'] = vi.fn(
      () => new Promise((_resolve, reject) => (refuse = reject))
    );
    const { result } = render(() => useStudentLessonSchedules('s-1'));
    await waitFor(() => expect(result.current.schedulesState.status).toBe('success'));
    let save!: Promise<void>;
    act(() => {
      save = result.current.updateSchedule({ id: 'one' } as never);
    });
    expect(result.current.pendingId).toBe('one');
    await act(async () => {
      refuse(new Error('slot taken'));
      await expect(save).rejects.toThrow('slot taken');
    });
    expect(result.current.pendingId).toBeNull();
  });

  it('asks for nothing until there is a student', () => {
    const { result } = render(() => useStudentLessonSchedules(undefined));
    expect(result.current.schedulesState).toEqual({ status: 'idle' });
    expect(mocks.routes['lessons/getStudentLessonSchedules']).not.toHaveBeenCalled();
  });
});

describe('useLessonBlocks', () => {
  it('keeps blocks in week order through each change', async () => {
    const block = (id: string, dayOfWeek: number, startMinutes: number) => ({
      id, dayOfWeek, startMinutes, ...stamps,
    });
    let stored = [block('thu', 4, 900), block('tue-late', 2, 1000), block('tue', 2, 900)];
    mocks.routes = {
      'lessons/getLessonBlocks': answer(() => ({ blocks: stored })),
      'lessons/createLessonBlock': answer(() => {
        stored = [...stored, block('wed', 3, 900)];
        return { block: stored[3] };
      }),
      'lessons/updateLessonBlock': answer(() => {
        stored = stored.map((b) => (b.id === 'tue' ? block('tue', 5, 900) : b));
        return { block: block('tue', 5, 900) };
      }),
      'lessons/deleteLessonBlock': answer(() => {
        stored = stored.filter((b) => b.id !== 'thu');
        return { success: true };
      }),
    };
    const { result } = render(() => useLessonBlocks());
    const shown = () => ids(result.current.lessonBlocksState);
    await waitFor(() => expect(shown()).toEqual(['tue', 'tue-late', 'thu']));
    await act(() => result.current.createLessonBlock({} as never));
    await waitFor(() => expect(shown()).toEqual(['tue', 'tue-late', 'wed', 'thu']));
    await act(() => result.current.updateLessonBlock({ id: 'tue' } as never));
    await waitFor(() => expect(shown()).toEqual(['tue-late', 'wed', 'thu', 'tue']));
    await act(() => result.current.deleteLessonBlock('thu'));
    await waitFor(() => expect(shown()).toEqual(['tue-late', 'wed', 'tue']));
  });
});

describe('useLessonInquiries', () => {
  const inquiry = (id: string, day: number, status = 'new') => ({
    id, status, submittedAt: new Date(`2026-06-0${day}T00:00:00.000Z`), ...stamps,
  });
  it('shows the newest first, and one that moved on leaves a filtered list', async () => {
    let stored = [inquiry('old', 1), inquiry('recent', 5)];
    mocks.routes = {
      'lessons/getLessonInquiries': vi.fn(async ({ status }) =>
        sent({ inquiries: stored.filter((i) => !status || i.status === status) })
      ),
      'lessons/updateLessonInquiryStatus': vi.fn(async ({ id, status }) => {
        stored = stored.map((i) => (i.id === id ? { ...i, status } : i));
        return sent({ inquiry: stored.find((i) => i.id === id) });
      }),
    };
    const { result } = render(() => ({
      all: useLessonInquiries(),
      fresh: useLessonInquiries({ status: 'new' as never }),
    }));
    await waitFor(() => expect(ids(result.current.all.inquiriesState)).toEqual(['recent', 'old']));
    await waitFor(() => expect(ids(result.current.fresh.inquiriesState)).toHaveLength(2));
    await act(() => result.current.fresh.updateStatus('recent', 'contacted' as never));
    await waitFor(() => expect(ids(result.current.fresh.inquiriesState)).toEqual(['old']));
    await waitFor(() => {
      const state = result.current.all.inquiriesState;
      expect(state.status === 'success' && state.data[0].status).toBe('contacted');
    });
    expect(result.current.fresh.updatingId).toBeNull();
  });
});

describe('useMyWeek', () => {
  it('asks for seven local days, even across a clock change', async () => {
    mocks.routes = { 'lessons/getMyWeek': answer(() => ({ commitments: [], blocks: [] })) };
    // The week clocks go back in the US.
    const { result } = render(() => useMyWeek(new Date(2026, 10, 1)));
    await waitFor(() => expect(result.current.weekState.status).toBe('success'));
    expect(mocks.routes['lessons/getMyWeek']).toHaveBeenCalledWith({
      from: new Date(2026, 10, 1).toISOString(),
      to: new Date(2026, 10, 8).toISOString(),
    });
  });
});

describe('useInbox', () => {
  it('a refresh already on its way does not bring back a dismissed item', async () => {
    const items = [{ key: 'a' }, { key: 'b' }];
    let finishRefresh!: () => void;
    mocks.routes = {
      'lessons/getInbox': answer(() => ({ items })),
      'lessons/dismissInboxItem': answer(() => ({ key: 'a' })),
    };
    const { client, wrapper } = queryWrapper();
    const { result } = renderHook(() => useInbox(), { wrapper });
    const shown = () =>
      result.current.inboxState.status === 'success' && result.current.inboxState.data.map((i) => i.key);
    await waitFor(() => expect(shown()).toEqual(['a', 'b']));

    mocks.routes['lessons/getInbox'] = vi.fn(async () => {
      await new Promise<void>((resolve) => {
        finishRefresh = resolve;
      });
      return { data: { items } };
    });
    let refresh!: Promise<void>;
    act(() => {
      refresh = client.invalidateQueries({ queryKey: ['inbox'] });
    });
    await act(() => result.current.dismiss('a'));
    await act(async () => {
      finishRefresh();
      await refresh;
    });
    expect(shown()).toEqual(['b']);
  });
});

describe('useTeacherLessons', () => {
  it('asks for one teacher over whole days, and again only when the day changes', async () => {
    const call = answer(() => ({ lessons: [{ id: 'l1', scheduledAt: new Date('2026-12-08T21:00:00Z') }] }));
    mocks.routes = { 'lessons/getLessons': call };
    const { wrapper } = queryWrapper();
    const { result, rerender } = renderHook(
      ({ dates }: { dates: Date[] }) => useTeacherLessons('t1', dates),
      { wrapper, initialProps: { dates: [new Date(2026, 11, 8, 16), new Date('nope')] } }
    );
    await waitFor(() => expect(ids(result.current.teacherLessonsState)).toEqual(['l1']));
    expect(call).toHaveBeenCalledWith({
      teacherId: 't1',
      from: new Date(2026, 11, 8).toISOString(),
      to: new Date(2026, 11, 8, 23, 59, 59, 999).toISOString(),
    });

    rerender({ dates: [new Date(2026, 11, 8, 17)] });
    expect(call).toHaveBeenCalledTimes(1);
    rerender({ dates: [new Date(2026, 11, 9, 17)] });
    expect(result.current.teacherLessonsState.status).toBe('loading');
    await waitFor(() => expect(call).toHaveBeenCalledTimes(2));
  });

  it('waits for a real date', () => {
    const call = answer(() => ({ lessons: [] }));
    mocks.routes = { 'lessons/getLessons': call };
    const { result } = render(() => useTeacherLessons('t1', [new Date('nope')]));
    expect(result.current.teacherLessonsState.status).toBe('idle');
    expect(call).not.toHaveBeenCalled();
  });
});
