'use client';

import { GiftCertificatePage } from './GiftCertificatePage';
import { PersonalGiftPage, type PersonalGiftDetails } from './PersonalGiftPage';
import { PrintPages } from './PrintPages';
import type { GiftCertificateDesign } from './certificate-designs';

/** One certificate to draw. */
export interface CertificateToPrint {
  /** Unique on the page: the card id. */
  key: string;
  design: GiftCertificateDesign;
  kind: 'amount' | 'class';
  /** "$25", or a class type's name. */
  headline: string;
  /** The full code. */
  code: string;
  /**
   * Set for a gift a buyer prints themselves: the names, note and picture that
   * go on it. Without it the page is the shop's own printed stock.
   */
  personal?: PersonalGiftDetails;
}

function Page({ certificate }: { certificate: CertificateToPrint }) {
  if (certificate.personal) {
    return (
      <PersonalGiftPage
        {...certificate.personal}
        design={certificate.design}
        kind={certificate.kind}
        headline={certificate.headline}
        code={certificate.code}
      />
    );
  }
  return (
    <GiftCertificatePage
      design={certificate.design}
      kind={certificate.kind}
      headline={certificate.headline}
      code={certificate.code}
    />
  );
}

/**
 * Gift cards and vouchers to print, one per page. Shared by Katie's printed
 * batches (#314) and the gift a buyer prints from their email (#371).
 */
export function GiftCertificatePrintPages({
  certificates,
}: {
  certificates: readonly CertificateToPrint[];
}) {
  return (
    <PrintPages
      pages={certificates.map((certificate) => ({
        key: certificate.key,
        page: <Page certificate={certificate} />,
      }))}
    />
  );
}
