'use client';

import { useEffect, useState } from 'react';
import { EmailOptOutView } from '../../components/waitlist-follow-up';
import { useEmailOptOut } from '../../hooks';

/**
 * `/email-opt-out#<token>`: "Stop these emails" from the waitlist follow-up.
 * Public, no sign-in. The token stays in the `#fragment`, which the browser
 * never sends to a server, and is posted only when the button is pressed.
 */
export default function EmailOptOutPage() {
  const [token, setToken] = useState<string | undefined>(undefined);
  useEffect(() => {
    setToken(window.location.hash.replace(/^#/, '').trim());
  }, []);
  const { optOutState, optOut } = useEmailOptOut();

  // Nothing to say until the browser has read the link.
  if (token === undefined) return null;
  return (
    <EmailOptOutView
      hasToken={token !== ''}
      optOutState={optOutState}
      onOptOut={() => void optOut(token)}
    />
  );
}
