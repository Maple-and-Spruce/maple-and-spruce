/**
 * A US phone number as `+13045550123`, or undefined if it is not one. Texts
 * can only go to these. It cannot tell a mobile from a landline.
 */
export function toUsPhoneE164(phone: string | null | undefined): string | undefined {
  const digits = (phone ?? '').replace(/\D/g, '');
  const local =
    digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  // Area codes and exchanges never start with 0 or 1.
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(local) ? `+1${local}` : undefined;
}
