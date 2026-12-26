'use client';

import { Fragment, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { GlobalStyles, Paper, Stack } from '@mui/material';

const PRINT_ROOT = 'gift-certificate-print-root';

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

/**
 * Letter pages on screen as a preview, and on paper (or in a PDF) one per
 * sheet and nothing else.
 *
 * The printed copy is drawn straight into `<body>`, outside the page layout,
 * so the surrounding chrome cannot add margins, a sidebar or blank pages. The
 * pages are direct siblings there, which is what puts a page break between
 * them and none after the last.
 */
export function PrintPages({
  pages,
}: {
  pages: ReadonlyArray<{ key: string; page: ReactNode }>;
}): ReactElement {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <>
      {printStyles}
      <Stack spacing={3} sx={{ overflowX: 'auto', maxWidth: '100%' }}>
        {pages.map(({ key, page }) => (
          <Paper key={key} elevation={3} sx={{ width: 'fit-content' }}>
            {page}
          </Paper>
        ))}
      </Stack>
      {mounted &&
        createPortal(
          <div className={PRINT_ROOT} aria-hidden="true">
            {pages.map(({ key, page }) => (
              <Fragment key={key}>{page}</Fragment>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}
