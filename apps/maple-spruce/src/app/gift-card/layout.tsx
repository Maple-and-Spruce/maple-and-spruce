import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Buyers land here from their gift card email, so the tab names the studio,
// not the admin app. The page shows a code, so search engines stay out and no
// referrer is sent from it.
export const metadata: Metadata = {
  title: 'Your gift certificate | Maple & Spruce Folk Arts Collective',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function PrintableGiftCardLayout({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  return children;
}
