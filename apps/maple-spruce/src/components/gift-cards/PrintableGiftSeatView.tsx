'use client';

import { Alert, Box, Button, Skeleton, Typography } from '@mui/material';
import PrintIcon from '@mui/icons-material/Print';
import type { RequestState } from '@maple/ts/domain';
import type { GetGiftSeatResponse } from '@maple/ts/firebase/api-types';
import { GiftSeatPage } from './GiftSeatPage';
import { PrintPages } from './PrintPages';

/**
 * The page a buyer opens from their confirmation email to print the card for a
 * class seat they gave. Public: the emailed link is the key.
 *
 * Customer copy: plain words, no em dashes.
 */
export function PrintableGiftSeatView({
  seatState,
  onPrint = () => window.print(),
}: {
  seatState: RequestState<GetGiftSeatResponse>;
  /** Opens the browser's print window. Replaced in stories. */
  onPrint?: () => void;
}) {
  const seat = seatState.status === 'success' ? seatState.data : undefined;
  return (
    <Box sx={{ maxWidth: 880, mx: 'auto', px: 2, py: 4 }}>
      <Typography sx={{ color: 'primary.main', fontWeight: 700, fontSize: 20, mb: 3 }}>
        Maple &amp; Spruce Folk Arts
      </Typography>
      <Typography variant="h4" component="h1" sx={{ mb: 1 }}>
        {seat ? `A card for ${seat.recipientName}` : 'Your gift'}
      </Typography>
      {seatState.status === 'error' ? (
        <Alert severity="error" sx={{ mt: 2 }}>
          {seatState.error}
          <Box component="span" sx={{ display: 'block', mt: 1 }}>
            Questions? Email katie@mapleandsprucefolkarts.com or text 304-314-4506.
          </Box>
        </Alert>
      ) : (
        <>
          <Typography color="textSecondary" sx={{ mb: 2, maxWidth: 640 }}>
            Print it on US Letter paper at 100% scale, or choose Save as PDF in the print
            window.
          </Typography>
          <Button
            variant="contained"
            startIcon={<PrintIcon />}
            onClick={onPrint}
            disabled={!seat}
            sx={{ mb: 3 }}
          >
            Print or save as PDF
          </Button>
          {seat ? (
            <PrintPages pages={[{ key: 'gift-seat', page: <GiftSeatPage seat={seat} /> }]} />
          ) : (
            <Box aria-busy="true" aria-label="Loading your card">
              <Skeleton
                variant="rectangular"
                sx={{ width: '612pt', maxWidth: '100%', height: '792pt' }}
              />
            </Box>
          )}
        </>
      )}
    </Box>
  );
}
