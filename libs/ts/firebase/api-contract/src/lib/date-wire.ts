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
function asJsonWould(value: unknown): unknown {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : new Date(value);
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value + 0 : null;
  }
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : asJsonWould(item)));
  }
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .map(([key, item]) => [key, asJsonWould(item)])
    );
  }
  return value;
}

export function encodeDates(data: unknown): unknown {
  const { json, meta } = superjson.serialize(asJsonWould(data));
  if (!meta) return json;
  if (!isPlainObject(json)) {
    throw new TypeError('Only an object can carry dates over the wire');
  }
  return { ...json, [META]: meta };
}

export function decodeDates(data: unknown): unknown {
  if (!isPlainObject(data) || !(META in data)) return data;
  const { [META]: meta, ...json } = data;
  return superjson.deserialize({ json, meta } as Parameters<
    typeof superjson.deserialize
  >[0]);
}
