// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  routes: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock('firebase/functions', () => ({
  httpsCallable: vi.fn(),
  httpsCallableFromURL: (_functions: unknown, route: string) => mocks.routes[route],
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => ({}),
  routerCallableUrl: (router: string, route: string) => `${router}/${route}`,
}));

import { musicTogetherApi } from '@maple/ts/firebase/api-contract';
import { queryWrapper } from './testing/query-wrapper';
import { useMusicTogetherDemoRsvps } from './useMusicTogetherDemoRsvps';
import { useMusicTogetherDemos } from './useMusicTogetherDemos';
import { useMusicTogetherInterest } from './useMusicTogetherInterest';
import { useMusicTogetherSections } from './useMusicTogetherSections';
import { useMusicTogetherSemesters } from './useMusicTogetherSemesters';

const at = (day: number) => new Date(`2026-09-0${day}T14:00:00.000Z`);
const stamps = { createdAt: at(1), updatedAt: at(1) };
/** What arrives over the wire: dates as text, and a list of which they are. */
const answer = <T,>(data: () => T) =>
  vi.fn(async (_request?: unknown) => ({
    data: JSON.parse(JSON.stringify(musicTogetherApi.wire.encode(data()))),
  }));
const render = <T,>(use: () => T) => renderHook(use, { wrapper: queryWrapper().wrapper });
const ids = (state: { status: string; data?: { id: string }[] }) =>
  state.status === 'success' ? state.data?.map((x) => x.id) : state.status;

describe('Music Together sections', () => {
  const section = (id: string, day: number, name = id) => ({
    id, name, sessions: [{ dateTime: at(day) }], ...stamps,
  });
  let stored: ReturnType<typeof section>[];
  beforeEach(() => {
    stored = [section('late', 8), section('early', 2)];
    const save = (change: () => ReturnType<typeof section>) =>
      answer(() => ({ section: change() }));
    mocks.routes = {
      'musicTogether/getMusicTogetherSections': answer(() => ({
        sections: stored,
        counts: { early: { families: stored.length } },
      })),
      'musicTogether/getMusicTogetherInterest': answer(() => ({
        entries: [{ id: 'i-1', ...stamps }],
        demand: {},
        sectionNames: Object.fromEntries(stored.map((s) => [s.id, s.name])),
      })),
      'musicTogether/createMusicTogetherSection': save(() => {
        stored = [...stored, section('mid', 5)];
        return stored[2];
      }),
      'musicTogether/updateMusicTogetherSection': save(() => {
        stored = [section('late', 8), section('early', 9, 'Renamed')];
        return stored[1];
      }),
      'musicTogether/duplicateMusicTogetherSection': save(() => {
        stored = [...stored, section('copy', 3)];
        return stored[stored.length - 1];
      }),
    };
  });

  it('keeps the soonest first and the counts current through each change', async () => {
    const { result } = render(() => useMusicTogetherSections());
    expect(result.current.countsBySection).toEqual({});
    await waitFor(() => expect(ids(result.current.sectionsState)).toEqual(['early', 'late']));
    await act(() => result.current.createSection({} as never));
    await waitFor(() => expect(ids(result.current.sectionsState)).toEqual(['early', 'mid', 'late']));
    await waitFor(() => expect(result.current.countsBySection['early'].families).toBe(3));
    await act(() => result.current.duplicateSection('early'));
    await waitFor(() =>
      expect(ids(result.current.sectionsState)).toEqual(['early', 'copy', 'mid', 'late'])
    );
  });

  it('gives real dates on load and after a save, not text', async () => {
    const { result } = render(() => useMusicTogetherSections());
    const first = () =>
      result.current.sectionsState.status === 'success'
        ? result.current.sectionsState.data[0].sessions[0].dateTime
        : undefined;
    await waitFor(() => expect(first()).toEqual(at(2)));
    let saved: { sessions: { dateTime: Date }[] } | undefined;
    await act(async () => {
      saved = await result.current.updateSection({ id: 'early' } as never);
    });
    expect(saved?.sessions[0].dateTime).toEqual(at(9));
    await waitFor(() => expect(first()).toEqual(at(8)));
  });

  it('renaming a section renames it in the interest list on the same page', async () => {
    const { result } = render(() => ({
      sections: useMusicTogetherSections(),
      interest: useMusicTogetherInterest(),
    }));
    const names = () =>
      result.current.interest.interestState.status === 'success'
        ? result.current.interest.interestState.data.sectionNames
        : undefined;
    await waitFor(() => expect(names()).toEqual({ late: 'late', early: 'early' }));
    await waitFor(() => expect(result.current.sections.sectionsState.status).toBe('success'));
    await act(() => result.current.sections.updateSection({ id: 'early' } as never));
    await waitFor(() => expect(names()).toEqual({ late: 'late', early: 'Renamed' }));
  });
});

describe('Music Together demos', () => {
  const demo = (id: string, day: number) => ({ id, dateTime: at(day), createdAt: at(1) });
  let stored: ReturnType<typeof demo>[];
  beforeEach(() => {
    stored = [demo('b', 6), demo('a', 2)];
    mocks.routes = {
      'musicTogether/getMusicTogetherDemos': answer(() => ({ demos: stored, counts: { a: { confirmed: 4 } } })),
      'musicTogether/getMusicTogetherDemoRsvps': answer(() => ({
        demos: stored.map((d) => ({
          demo: d,
          confirmed: [{ id: `r-${d.id}`, createdAt: at(1) }],
          waitlisted: [],
        })),
      })),
      'musicTogether/createMusicTogetherDemo': answer(() => {
        stored = [...stored, demo('c', 4)];
        return { demo: stored[2] };
      }),
      'musicTogether/updateMusicTogetherDemo': answer(() => {
        stored = stored.map((d) => (d.id === 'a' ? demo('a', 9) : d));
        return { demo: demo('a', 9) };
      }),
      'musicTogether/deleteMusicTogetherDemo': answer(() => {
        stored = stored.filter((d) => d.id !== 'b');
        return { success: true };
      }),
    };
  });

  it('keeps demos in date order, and the RSVP list in step with them', async () => {
    const { result } = render(() => ({
      list: useMusicTogetherDemos(),
      rsvps: useMusicTogetherDemoRsvps(),
    }));
    const groups = () =>
      result.current.rsvps.demoRsvpsState.status === 'success'
        ? result.current.rsvps.demoRsvpsState.data.demos.map((g) => g.demo.id).sort()
        : [];
    await waitFor(() => expect(ids(result.current.list.demosState)).toEqual(['a', 'b']));
    expect(result.current.list.countsByDemo['a']).toEqual({ confirmed: 4 });
    await act(() => result.current.list.createDemo({} as never));
    await waitFor(() => expect(ids(result.current.list.demosState)).toEqual(['a', 'c', 'b']));
    await waitFor(() => expect(groups()).toEqual(['a', 'b', 'c']));
    await act(() => result.current.list.updateDemo({ id: 'a' } as never));
    await waitFor(() => expect(ids(result.current.list.demosState)).toEqual(['c', 'b', 'a']));
    await act(() => result.current.list.deleteDemo('b'));
    await waitFor(() => expect(ids(result.current.list.demosState)).toEqual(['c', 'a']));
    await waitFor(() => expect(groups()).toEqual(['a', 'c']));
  });
});

describe('Music Together semesters', () => {
  it('keeps terms in order, with real dates', async () => {
    const term = (id: string, day: number) => ({ id, name: id, startDate: at(day), ...stamps });
    let stored = [term('second', 6), term('first', 2)];
    mocks.routes = {
      'musicTogether/getMusicTogetherSemesters': answer(() => ({ semesters: stored })),
      'musicTogether/createMusicTogetherSemester': answer(() => {
        stored = [...stored, term('middle', 4)];
        return { semester: stored[2] };
      }),
      'musicTogether/updateMusicTogetherSemester': answer(() => {
        stored = stored.map((t) => (t.id === 'first' ? term('first', 9) : t));
        return { semester: term('first', 9) };
      }),
    };
    const { result } = render(() => useMusicTogetherSemesters());
    await waitFor(() => expect(ids(result.current.semestersState)).toEqual(['first', 'second']));
    await act(() => result.current.createSemester({} as never));
    await waitFor(() =>
      expect(ids(result.current.semestersState)).toEqual(['first', 'middle', 'second'])
    );
    await act(() => result.current.updateSemester({ id: 'first' } as never));
    await waitFor(() =>
      expect(ids(result.current.semestersState)).toEqual(['middle', 'second', 'first'])
    );
    const state = result.current.semestersState;
    expect(state.status === 'success' && state.data[0].startDate).toEqual(at(4));
  });
});
