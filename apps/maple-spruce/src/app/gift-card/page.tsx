'use client';

import { useEffect, useState } from 'react';
import { PrintableGiftCardView } from '../../components/gift-cards';
import { usePrintableGiftCard } from '../../hooks';

/**
 * `/gift-card#<token>`: a buyer's gift card on the printed certificate design
 * (#371), opened from the gift card email. Public, no sign-in.
 *
 * The token is read from the URL's `#fragment`, which the browser never sends
 * to a server, so it stays out of request logs and `Referer` headers. It is
 * posted to `giftCards/getPrintableGiftCard`, which checks it against the hash
 * on the card's record and reads the code from Square.
 */
export default function PrintableGiftCardPage() {
  const [token, setToken] = useState<string | undefined>(undefined);
  useEffect(() => {
    const read = () => setToken(window.location.hash.replace(/^#/, '').trim());
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const { cardState } = usePrintableGiftCard(token);
  return <PrintableGiftCardView cardState={cardState} />;
}
