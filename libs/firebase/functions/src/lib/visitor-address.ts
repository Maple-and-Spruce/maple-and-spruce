/**
 * The part of an IP address that identifies one visitor, for counting.
 *
 * A home or phone connection gets a whole IPv6 /64 and its devices move around
 * inside it, so the first four groups are the visitor and the rest is not. An
 * IPv4 address, plain or written inside an IPv6 one, is already one visitor.
 * Anything unrecognised is returned as it came.
 */
export function visitorAddress(ip: string): string {
  const address = ip.trim().toLowerCase().split('%')[0];
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address);
  if (mapped) return mapped[1];
  if (!/^[0-9a-f:]+$/.test(address) || !address.includes(':')) return address;

  const halves = address.split('::');
  if (halves.length > 2) return address;
  const groups = (part: string): string[] => (part ? part.split(':') : []);
  const head = groups(halves[0]);
  const tail = groups(halves[1] ?? '');
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return address;

  const full = [...head, ...Array<string>(missing).fill('0'), ...tail];
  const network = full.slice(0, 4).map((group) => parseInt(group, 16).toString(16));
  return `${network.join(':')}::/64`;
}
