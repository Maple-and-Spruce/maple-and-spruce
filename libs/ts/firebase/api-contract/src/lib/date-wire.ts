/**
 * Dates over JSON (ADR-041).
 *
 * The data is sent exactly as `JSON.stringify` always sent it, plus a `__meta`
 * list saying which of its texts are dates. A page that knows nothing of the
 * list reads the same data it always did.
 */
import superjson from 'superjson';

const META = '__meta';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * What `JSON.stringify` would keep, with dates left as dates.
 *
 * Superjson also records `undefined`, `NaN` and shared references, and sends
 * `null` or text in their place. A page without a decoder would then see `null`
 * for a field that used to be absent.
 */
function asJsonWould(value: unknown, keepMissing = false): unknown {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : new Date(value);
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value + 0 : null;
  }
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : asJsonWould(item, keepMissing)));
  }
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => keepMissing || item !== undefined)
        .map(([key, item]) => [
          key,
          item === undefined ? null : asJsonWould(item, keepMissing),
        ])
    );
  }
  return value;
}

/** A server's answer. A missing field is left out, as `res.json` does. */
export function encodeDates(data: unknown): unknown {
  return withDateList(asJsonWould(data));
}

/**
 * A browser's request. A missing field is sent as `null`, as Firebase's own
 * client does: a form that empties a box sends `undefined`, and `null` is what
 * tells the server to clear the field rather than leave it alone.
 */
export function encodeRequest(data: unknown): unknown {
  return withDateList(asJsonWould(data ?? null, true));
}

function withDateList(data: unknown): unknown {
  const { json, meta } = superjson.serialize(data);
  if (!meta) return json;
  if (!isPlainObject(json)) {
    throw new TypeError('Only an object can carry dates over the wire');
  }
  return { ...json, [META]: meta };
}

/**
 * The list as `encodeDates` writes it: paths, each marked as a date. Superjson
 * can also rebuild sets, patterns and more, which no handler expects.
 */
function onlyDates(meta: unknown): Record<string, ['Date']> {
  const values = isPlainObject(meta) ? meta['values'] : undefined;
  const isDate = (type: unknown) =>
    Array.isArray(type) && type.length === 1 && type[0] === 'Date';
  if (!isPlainObject(values) || !Object.values(values).every(isDate)) {
    throw new TypeError('The list of dates is not valid');
  }
  return values as Record<string, ['Date']>;
}

export function decodeDates(data: unknown): unknown {
  if (!isPlainObject(data) || !(META in data)) return data;
  const { [META]: meta, ...json } = data;
  return superjson.deserialize({
    json,
    meta: { values: onlyDates(meta), v: 1 },
  } as Parameters<typeof superjson.deserialize>[0]);
}
