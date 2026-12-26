/**
 * Square's limit on `idempotency_key` for payments, refunds and cards on file.
 * (Its other endpoints allow 128 or more.) A longer one is rejected in a way
 * that reads like a decline: `Field must not be greater than 45 length`.
 */
export const MAX_SQUARE_IDEMPOTENCY_KEY_LENGTH = 45;

/**
 * FNV-1a, 64-bit, as 16 lowercase hex characters.
 *
 * Hand-rolled because this lib is isomorphic — the admin app imports it — so
 * `node:crypto` is not available, and a hashing dependency for one 16-character
 * digest is not worth the install. Collision resistance is not the job here:
 * two different ids colliding would mean Square returning the wrong
 * original answer, and at 64 bits that needs billions of charges before it is
 * worth thinking about.
 */
export function fnv1a64Hex(input: string): string {
  const PRIME = 0x100000001b3n;
  const MASK = 0xffffffffffffffffn;
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < input.length; i++) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * PRIME) & MASK;
  }
  return hash.toString(16).padStart(16, '0');
}
