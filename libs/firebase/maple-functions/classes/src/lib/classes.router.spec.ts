import { describe, expect, it, vi } from 'vitest';

vi.mock('@maple/firebase/database', () => ({}));
vi.mock('firebase-admin/storage', () => ({ getStorage: vi.fn() }));
vi.mock('@maple/firebase/functions', () => {
  // Each route records what its builder chain asked for.
  const step = (declared: Record<string, unknown>) => ({
    requiringRole: (role: unknown) => step({ ...declared, role }),
    validating: (suite: unknown) => step({ ...declared, validated: suite }),
    asRoute: ({ name }: { name: string }) => ({ ...declared, handler: name }),
  });
  return {
    Functions: { endpoint: step({}), router: (_api: unknown, routes: unknown) => routes },
    Role: { Admin: 'admin', Clerk: 'clerk' },
  };
});

import { classesApi } from '@maple/ts/firebase/api-contract';
import { classMonthPlanValidation, classValidation } from '@maple/ts/validation';
import { classes } from './classes.router';

describe('classes router', () => {
  it('lets clerks read, and add to a category pool, and nothing else', () => {
    const staff = ['admin', 'clerk'];
    const gate = (role: unknown) => (name: string) => [name, { handler: name, role }];
    expect(classes).toEqual({
      ...Object.fromEntries(
        ['getClasses', 'getClass', 'getClassCategories', 'uploadCategoryGalleryImage'].map(
          gate(staff)
        )
      ),
      ...Object.fromEntries(
        [
          'updateClass',
          'deleteClass',
          'duplicateClass',
          'createClassCategory',
          'updateClassCategory',
          'deleteClassCategory',
          'reorderClassCategories',
          'uploadClassImage',
          'uploadClassGalleryImage',
          'getClassMonthPlans',
        ].map(gate('admin'))
      ),
      createClass: { handler: 'createClass', role: 'admin', validated: classValidation },
      setClassMonthPlan: {
        handler: 'setClassMonthPlan',
        role: 'admin',
        validated: classMonthPlanValidation,
      },
    });
    expect(Object.keys(classes).sort()).toEqual(Object.keys(classesApi.routes).sort());
  });
});
