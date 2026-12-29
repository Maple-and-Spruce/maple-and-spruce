// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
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

import { queryWrapper } from './testing/query-wrapper';
import { useClassMonthPlans } from './useClassMonthPlans';

const march = { month: '2027-03', settled: true, updatedAt: '2026-12-29T00:00:00Z' };

describe('useClassMonthPlans', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.routes = {
      'classes/getClassMonthPlans': vi.fn().mockResolvedValue({ data: { plans: [march] } }),
      'classes/setClassMonthPlan': vi.fn(async (plan) => ({ data: { plan } })),
    };
  });

  const load = async () => {
    const { result } = renderHook(() => useClassMonthPlans(), {
      wrapper: queryWrapper().wrapper,
    });
    await waitFor(() => expect(result.current.plansState.status).toBe('success'));
    return result;
  };

  it('replaces only the month that was answered', async () => {
    const result = await load();
    const february = { month: '2027-02', quietUntil: '2027-01-11' };
    let saved = false;
    await act(async () => {
      saved = await result.current.setPlan(february);
    });
    expect(saved).toBe(true);
    await waitFor(() =>
      expect(result.current.plansState).toEqual({ status: 'success', data: [march, february] })
    );
  });

  it('keeps the old answer and says so when saving fails', async () => {
    mocks.routes['classes/setClassMonthPlan'].mockRejectedValue(new Error('unavailable'));
    const result = await load();
    await act(async () => {
      expect(await result.current.setPlan({ month: '2027-03' })).toBe(false);
    });
    expect(result.current.plansState).toEqual({ status: 'success', data: [march] });
    expect(result.current.saveError).toMatch(/Couldn't save/);
  });
});
