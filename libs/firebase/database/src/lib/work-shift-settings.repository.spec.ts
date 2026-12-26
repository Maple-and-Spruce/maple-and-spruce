import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ doc: undefined as Record<string, unknown> | undefined }));
vi.mock('./utilities/database.config', () => {
  const doc = () => ({
    get: async () => ({ data: () => state.doc }),
    set: async (data: Record<string, unknown>) => {
      state.doc = { ...state.doc, ...data };
    },
  });
  return { getDb: () => ({ collection: () => ({ doc }) }) };
});

import { WorkShiftSettingsRepository } from './work-shift-settings.repository';

const pay = { teamMemberId: 'TM1', rateCents: { shop: 1100, handyman: 1700, lessons: 2300 } };

describe('WorkShiftSettingsRepository', () => {
  beforeEach(() => {
    state.doc = undefined;
  });

  it('has no PIN and no pay until they are set, and lets no PIN in', async () => {
    expect(await WorkShiftSettingsRepository.get()).toEqual({ hasPin: false });
    expect(await WorkShiftSettingsRepository.isPin('482913')).toBe(false);
  });

  it('checks the PIN but never stores or returns it', async () => {
    expect(await WorkShiftSettingsRepository.set(pay, '482913', 'uid')).toEqual({
      hasPin: true,
      settings: pay,
    });
    expect(JSON.stringify(state.doc)).not.toContain('482913');
    expect(await WorkShiftSettingsRepository.isPin('482913')).toBe(true);
    expect(await WorkShiftSettingsRepository.isPin('482914')).toBe(false);
  });

  it('reads settings saved before a kind existed, without a rate for it', async () => {
    state.doc = { teamMemberId: 'TM1', rateCents: { shop: 1100, handyman: 1700 } };
    expect((await WorkShiftSettingsRepository.get()).settings).toEqual({
      teamMemberId: 'TM1',
      rateCents: { shop: 1100, handyman: 1700 },
    });
  });

  it('keeps the PIN when only pay changes', async () => {
    await WorkShiftSettingsRepository.set(pay, '482913');
    await WorkShiftSettingsRepository.set({ ...pay, teamMemberId: 'TM2' });
    expect(await WorkShiftSettingsRepository.isPin('482913')).toBe(true);
  });
});
