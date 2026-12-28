import { describe, expect, it } from 'vitest';
import {
  CANCELLATION_REASONS,
  cancellationReasonLabel,
  parseCancellationReason,
} from './cancellation-reason';

describe('cancellation reasons', () => {
  it('reads back every reason on the list, in its own words', () => {
    for (const { value, label } of CANCELLATION_REASONS) {
      expect(parseCancellationReason(value)).toBe(value);
      expect(cancellationReasonLabel(value)).toBe(label);
    }
  });

  it.each([undefined, null, '', 'nonsense', 3, {}])('ignores %j', (raw) => {
    expect(parseCancellationReason(raw)).toBeUndefined();
  });
});
