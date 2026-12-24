import { describe, expect, it, vi } from 'vitest';
import { createClient, defineApi, route } from './contract';

const when = new Date('2027-01-02T03:04:05.000Z');
const thingsApi = defineApi('things', {
  getThing: route<{ after: Date }, { at: Date }>(),
  removeThing: route<{ id: string }, { success: boolean }>(),
});

describe('createClient', () => {
  it('sends each call to its own route, with dates both ways', async () => {
    const send = vi.fn(async (_router: string, name: string, data: unknown) =>
      // The server's half of the exchange, through real JSON.
      name === 'getThing'
        ? JSON.parse(
            JSON.stringify(
              thingsApi.wire.encode({
                at: (thingsApi.wire.decode(data) as { after: Date }).after,
              })
            )
          )
        : { success: true }
    );
    const things = createClient(thingsApi, send);

    expect(await things.getThing({ after: when })).toEqual({ at: when });
    expect(await things.removeThing({ id: 'a' })).toEqual({ success: true });
    expect(send).toHaveBeenLastCalledWith('things', 'removeThing', { id: 'a' });
  });

  it('passes a failure on untouched', async () => {
    const failure = new Error('Discount code "SAVE" already exists');
    const things = createClient(thingsApi, async () => {
      throw failure;
    });
    await expect(things.removeThing({ id: 'a' })).rejects.toBe(failure);
  });
});
