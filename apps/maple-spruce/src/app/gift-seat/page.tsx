'use client';

import { useEffect, useState } from 'react';
import { PrintableGiftSeatView } from '../../components/gift-cards';
import { useGiftSeat } from '../../hooks';

/**
 * `/gift-seat#<token>`: the card for a class seat given as a gift, opened from
 * the buyer's confirmation email. Public, no sign-in. The token is in the
 * URL's `#fragment`, which the browser never sends to a server.
 */
export default function GiftSeatCardPage() {
  const [token, setToken] = useState<string | undefined>(undefined);
  useEffect(() => {
    const read = () => setToken(window.location.hash.replace(/^#/, '').trim());
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const { seatState } = useGiftSeat(token);
  return <PrintableGiftSeatView seatState={seatState} />;
}
