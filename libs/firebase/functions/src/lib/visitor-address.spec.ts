/* oxlint-disable sonarjs/no-hardcoded-ip -- made-up addresses are what this file tests */
import { describe, expect, it } from 'vitest';
import { visitorAddress } from './visitor-address';

describe('visitorAddress', () => {
  it.each([
    ['192.0.2.10', '192.0.2.10'],
    ['::ffff:192.0.2.10', '192.0.2.10'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:db8:1:2::9', '2001:db8:1:2::/64'],
    ['2001:0DB8:0001:0002:ffff::1', '2001:db8:1:2::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
    ['fe80::1%en0', 'fe80:0:0:0::/64'],
  ])('%s counts as %s', (ip, visitor) => {
    expect(visitorAddress(ip)).toBe(visitor);
  });

  it('keeps neighbouring networks apart', () => {
    expect(visitorAddress('2001:db8:1:2::1')).not.toBe(visitorAddress('2001:db8:1:3::1'));
  });

  it.each(['unknown', '1:2:3', '1::2::3', '1:2:3:4:5:6:7:8:9'])(
    'returns %s as it came',
    (value) => {
      expect(visitorAddress(value)).toBe(value);
    }
  );
});
