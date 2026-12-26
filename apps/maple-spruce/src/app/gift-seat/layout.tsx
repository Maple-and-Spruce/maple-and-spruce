import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Buyers land here from their confirmation email, so the tab names the studio,
// not the admin app. It names two people, so search engines stay out.
export const metadata: Metadata = {
  title: 'Your gift | Maple & Spruce Folk Arts Collective',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function GiftSeatLayout({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  return children;
}
