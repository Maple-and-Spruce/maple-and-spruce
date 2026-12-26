import { describe, expect, it } from 'vitest';
import { routeGates } from './check-callable-roles';

describe('routeGates', () => {
  it.each(["'things'", 'thingsApi'])(
    'reads every gate, and the missing one, on Functions.router(%s, …)',
    (target) => {
      const text = `
        export const things = Functions.router(${target}, {
          list: Functions.endpoint
            .requiringRole([Role.Admin])
            .asRoute(async () => ({ requiringRole: true })),
          mine: Functions.endpoint.requiringAuth().asRoute(async () => ({})),
          open: Functions.endpoint.asRoute(async () => ({ requiringRole: 1 })),
        });`;
      expect(routeGates(text, 'things')).toEqual([
        { route: 'list', gate: 'role' },
        { route: 'mine', gate: 'auth' },
        { route: 'open', gate: 'public' },
      ]);
    }
  );
});
