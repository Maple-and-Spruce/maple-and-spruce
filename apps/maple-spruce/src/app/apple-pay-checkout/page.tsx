'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { ApplePayCheckout } from './ApplePayCheckout';

/**
 * The Apple Pay window the class page opens (see ApplePayCheckout). The class
 * page passes everything in the query string.
 */
function ApplePayCheckoutFromQuery(): React.ReactElement {
  const searchParams = useSearchParams();
  return (
    <ApplePayCheckout
      amountCents={Number(searchParams.get('amount') ?? '0')}
      applicationId={searchParams.get('applicationId') ?? ''}
      locationId={searchParams.get('locationId') ?? ''}
      label={searchParams.get('label') ?? 'Class Registration'}
      allowedOrigin={searchParams.get('origin') ?? ''}
    />
  );
}

/* ---------- Page component — SSR disabled ---------- */

const ApplePayCheckoutClient = dynamic(
  () => Promise.resolve({ default: ApplePayCheckoutFromQuery }),
  {
    ssr: false,
    loading: () => (
      <main
        style={{
          minHeight: '100vh',
          backgroundColor: '#F6F5EF',
          display: 'flex',
          justifyContent: 'center',
          padding: '32px 16px',
          fontFamily: 'Georgia, Times, "Times New Roman", serif',
          color: '#7A7A6E',
        }}
      >
        <p>Loading secure checkout…</p>
      </main>
    ),
  },
);

export default function ApplePayCheckoutPage(): React.ReactElement {
  return <ApplePayCheckoutClient />;
}
