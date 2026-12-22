/**
 * Newsletter sign-up validation suite: one email address.
 */
import { test, enforce, only } from 'vest';
import { staticSuite } from './static-suite';

export interface NewsletterSignupValidationInput {
  email?: string;
}

export const newsletterSignupValidation = staticSuite(
  (data: NewsletterSignupValidationInput, field?: string | string[]) => {
    only(field);

    test('email', 'Email is required', () => {
      enforce(typeof data.email === 'string' ? data.email : '').isNotBlank();
    });

    test('email', 'Email must be a valid email address', () => {
      if (data.email) {
        const email = String(data.email).trim();
        // Length first: anyone can call this, and the pattern is slow on a
        // very long string.
        enforce(email.length).lessThanOrEquals(254);
        enforce(email).matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
      }
    });
  },
);
