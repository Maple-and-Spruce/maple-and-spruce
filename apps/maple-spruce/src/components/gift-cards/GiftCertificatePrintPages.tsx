'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { GlobalStyles, Paper, Stack } from '@mui/material';
import { GiftCertificatePage } from './GiftCertificatePage';
import { PersonalGiftPage, type PersonalGiftDetails } from './PersonalGiftPage';
import type { GiftCertificateDesign } from './certificate-designs';

const PRINT_ROOT = 'gift-certificate-print-root';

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

/**
 * Printing shows only the certificates: everything else on the page (menus,
 * buttons, instructions) is hidden, the sheet has no margins, and the
 * background colour prints.
 */
const printStyles = (
  <GlobalStyles
    styles={{
      '@page': { size: 'letter', margin: 0 },
      [`.${PRINT_ROOT}`]: { display: 'none' },
      '@media print': {
        [`body > *:not(.${PRINT_ROOT})`]: { display: 'none !important' },
        [`.${PRINT_ROOT}`]: { display: 'block !important' },
        'html, body': {
          margin: 0,
          padding: 0,
          background: '#fff !important',
          printColorAdjust: 'exact',
          WebkitPrintColorAdjust: 'exact',
        },
      },
    }}
  />
);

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
 * Certificates on screen as a preview, and on paper (or in a PDF) one per US
 * Letter sheet and nothing else. Shared by Katie's printed batches (#314) and
 * the certificate a buyer prints from their gift card email (#371).
 *
 * The printed copy is drawn straight into `<body>`, outside the page layout,
 * so the surrounding chrome cannot add margins, a sidebar or blank pages. The
 * pages are direct siblings there, which is what puts a page break between
 * them and none after the last.
 */
export function GiftCertificatePrintPages({
  certificates,
}: {
  certificates: readonly CertificateToPrint[];
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <>
      {printStyles}
      <Stack spacing={3} sx={{ overflowX: 'auto', maxWidth: '100%' }}>
        {certificates.map((certificate) => (
          <Paper key={certificate.key} elevation={3} sx={{ width: 'fit-content' }}>
            <Page certificate={certificate} />
          </Paper>
        ))}
      </Stack>
      {mounted &&
        createPortal(
          <div className={PRINT_ROOT} aria-hidden="true">
            {certificates.map((certificate) => (
              <Page key={certificate.key} certificate={certificate} />
            ))}
          </div>,
          document.body
        )}
    </>
  );
}
