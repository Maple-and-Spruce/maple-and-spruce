import { describe, expect, it } from 'vitest';
import { newsletterSignupValidation } from './newsletter-signup.validation';

describe('newsletterSignupValidation', () => {
  it.each(['robin@example.com', '  robin@example.com '])('accepts %j', (email) => {
    expect(newsletterSignupValidation({ email }).hasErrors()).toBe(false);
  });

  it.each([undefined, '', '   ', 'robin', 'robin@example', `${'a'.repeat(250)}@example.com`])(
    'refuses %j',
    (email) => {
      expect(newsletterSignupValidation({ email }).hasErrors('email')).toBe(true);
    },
  );

  it('refuses an email that is not text', () => {
    const email = { $ne: '' } as unknown as string;
    expect(newsletterSignupValidation({ email }).hasErrors('email')).toBe(true);
  });
});
