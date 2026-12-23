import { describe, expect, it } from 'vitest';
import { decodeDates, encodeDates, encodeRequest } from './date-wire';

const overTheWire = (value: unknown) =>
  JSON.parse(JSON.stringify(encodeDates(value)));

const when = new Date('2027-01-02T03:04:05.000Z');

describe('dates over the wire', () => {
  it('brings dates back as dates, however deep', () => {
    const data = {
      list: [{ at: when, inner: { 'a.b': when } }],
      top: when,
    };
    expect(decodeDates(overTheWire(data))).toEqual(data);
  });

  it('leaves text that looks like a date as text', () => {
    const data = { note: '2027-01-02T03:04:05.000Z', at: when };
    expect(decodeDates(overTheWire(data))).toEqual(data);
  });

  it('sends the same data as before, so a page without a decoder still works', () => {
    const data = {
      at: when,
      sameAt: when,
      missing: undefined,
      empty: null,
      notANumber: NaN,
      negativeZero: -0,
      badDate: new Date('nonsense'),
      list: [undefined, 1, { gone: undefined, at: when }],
    };
    const { __meta, ...rest } = overTheWire(data);
    expect(__meta).toBeDefined();
    expect(rest).toEqual(JSON.parse(JSON.stringify(data)));
    expect(rest).not.toHaveProperty('missing');
  });

  it('tells the server to clear a field the form emptied', () => {
    expect(
      encodeRequest({ id: 'a', phone: undefined, more: { note: undefined, at: when } })
    ).toEqual({
      id: 'a',
      phone: null,
      more: { note: null, at: when.toISOString() },
      __meta: expect.anything(),
    });
    expect(encodeRequest(undefined)).toBeNull();
  });

  it('adds nothing when there are no dates', () => {
    expect(overTheWire({ success: true, missing: undefined })).toEqual({
      success: true,
    });
  });

  it('reads a request that carries no list, as an older page sends', () => {
    const data = { code: 'SAVE20', expiresAt: '2027-01-02T03:04:05.000Z' };
    expect(decodeDates(data)).toEqual(data);
    expect(decodeDates(undefined)).toBeUndefined();
  });

  it('refuses a list that reaches into built-in objects', () => {
    const attack = JSON.parse(
      '{"x":"2027-01-02T03:04:05.000Z","__meta":{"values":{"__proto__.polluted":["Date"]}}}'
    );
    expect(() => decodeDates(attack)).toThrow();
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it.each([
    ['a pattern', { values: { code: ['regexp'] } }],
    ['a set', { values: { code: ['set'] } }],
    ['a big number', { values: { code: ['bigint'] } }],
    ['a type inside a type', { values: { code: ['Date', { a: ['Date'] }] } }],
    ['no values', { referentialEqualities: { code: ['other'] } }],
    ['text', 'code'],
    ['nothing', null],
  ])('reads dates and nothing else: refuses %s', (_name, __meta) => {
    expect(() => decodeDates({ code: '5', __meta })).toThrow(
      'The list of dates is not valid'
    );
  });

  it('refuses to send dates in something that cannot carry the list', () => {
    expect(() => encodeDates([when])).toThrow('Only an object');
  });
});
