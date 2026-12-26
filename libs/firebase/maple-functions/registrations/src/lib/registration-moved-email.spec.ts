import { describe, expect, it } from 'vitest';
import { buildRegistrationMovedEmail } from './registration-moved-email';

const toClass = {
  name: 'Wheel <Pottery>',
  sessions: [
    { dateTime: new Date('2027-01-16T15:00:00Z') },
    { dateTime: new Date('2027-01-09T15:00:00Z') },
  ],
  durationMinutes: 90,
  whatToBring: 'An apron',
};

describe('buildRegistrationMovedEmail', () => {
  it('says what changed, when to come, and nothing about money', () => {
    const mail = buildRegistrationMovedEmail({
      customerName: 'Robin Ashfield',
      quantity: 1,
      confirmationNumber: 'MS-ABC234',
      fromClassName: 'Mosaics',
      toClass,
    });
    expect(mail.subject).toBe('Your spot is reserved: Wheel <Pottery>');
    expect(mail.text).toContain(
      'We moved your registration from Mosaics to Wheel <Pottery>. Your spot is reserved.'
    );
    expect(mail.text.indexOf('January 9')).toBeLessThan(mail.text.indexOf('January 16'));
    expect(mail.text).toContain('Duration: 1 hour 30 min per session');
    expect(mail.text).toContain('Confirmation: MS-ABC234');
    expect(mail.text).toContain('What to bring: An apron');
    expect(mail.text).not.toContain('$');
    expect(mail.text).not.toContain('\u2014');
    // Text from the class or the customer never becomes markup.
    expect(mail.html).toContain('Wheel &lt;Pottery&gt;');
    expect(mail.html).not.toContain('<Pottery>');
  });

  it('reads right for another date of the same class, and for a group', () => {
    const mail = buildRegistrationMovedEmail({
      quantity: 3,
      fromClassName: toClass.name,
      toClass: { ...toClass, sessions: [toClass.sessions[0]], durationMinutes: 45 },
    });
    expect(mail.subject).toMatch(/^Your spots are reserved/);
    expect(mail.text).toContain('Hi there,');
    expect(mail.text).toContain('to a new date. Your 3 spots are reserved.');
    expect(mail.text).toContain('pass the new date on');
    expect(mail.text).toContain('Duration: 45 minutes\n');
  });
});
