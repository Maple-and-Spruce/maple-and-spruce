import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Your hours | Maple & Spruce',
  robots: { index: false, follow: false },
};

export default function HoursLayout({ children }: { children: ReactNode }): ReactNode {
  return children;
}
