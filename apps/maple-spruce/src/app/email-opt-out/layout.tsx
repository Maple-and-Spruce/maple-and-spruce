import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Opened by customers from an email, so the tab names the studio.
export const metadata: Metadata = {
  title: 'Class suggestion emails | Maple & Spruce Folk Arts Collective',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function EmailOptOutLayout({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  return children;
}
