'use client';

import { Alert, Box, Button, Skeleton, Stack, Typography } from '@mui/material';
import PrintIcon from '@mui/icons-material/Print';
import type { RequestState } from '@maple/ts/domain';
import type { GetPrintableGiftCardResponse } from '@maple/ts/firebase/api-types';
import {
  GIFT_CERTIFICATE_DESIGNS,
  printableGiftCardHeadline,
} from './certificate-designs';
import { GiftCertificatePrintPages } from './GiftCertificatePrintPages';

/**
 * The page a buyer opens from their email to print the gift card or class
 * voucher they bought (#371), with the names and note on it. Public: the emailed link is the
 * key. Printing (or saving as a PDF) gives one US Letter page with only the
 * certificate on it.
 *
 * Customer copy: plain words, no em dashes.
 */
export function PrintableGiftCardView({
  cardState,
  onPrint = () => window.print(),
}: {
  cardState: RequestState<GetPrintableGiftCardResponse>;
  /** Opens the browser's print window. Replaced in stories. */
  onPrint?: () => void;
}) {
  const card = cardState.status === 'success' ? cardState.data : undefined;
  const gift = card?.kind === 'class' ? 'class voucher' : 'gift card';

  return (
    <Box sx={{ maxWidth: 880, mx: 'auto', px: 2, py: 4 }}>
      <Typography
        sx={{ color: 'primary.main', fontWeight: 700, fontSize: 20, mb: 3 }}
      >
        Maple &amp; Spruce Folk Arts
      </Typography>
      <Typography variant="h4" component="h1" sx={{ mb: 1 }}>
        {card ? `Your ${gift}` : 'Your gift'}
      </Typography>

      {cardState.status === 'error' ? (
        <Alert severity="error" sx={{ mt: 2 }}>
          {cardState.error}
          <Box component="span" sx={{ display: 'block', mt: 1 }}>
            The code is also in the email we sent you. Questions? Email
            katie@mapleandsprucefolkarts.com or call 304-314-4506.
          </Box>
        </Alert>
      ) : (
        <>
          <Typography color="textSecondary" sx={{ mb: 2, maxWidth: 640 }}>
            Print it on US Letter paper at 100% scale, or choose Save as PDF in
            the print window. Keep the code safe: it works like cash.
          </Typography>
          <Button
            variant="contained"
            startIcon={<PrintIcon />}
            onClick={onPrint}
            disabled={!card}
            sx={{ mb: 3 }}
          >
            Print or save as PDF
          </Button>
          {card ? (
            <GiftCertificatePrintPages
              certificates={[
                {
                  key: 'gift-card',
                  design: GIFT_CERTIFICATE_DESIGNS[card.design],
                  kind: card.kind,
                  headline: printableGiftCardHeadline(card),
                  code: card.code,
                  personal: {
                    recipientName: card.recipientName,
                    fromName: card.fromName,
                    message: card.message,
                    imageUrl: card.imageUrl,
                    imageAlt: card.imageAlt,
                  },
                },
              ]}
            />
          ) : (
            <Box aria-busy="true" aria-label="Loading your gift">
              <Skeleton
                variant="rectangular"
                sx={{ width: '612pt', maxWidth: '100%', height: '792pt' }}
              />
            </Box>
          )}
        </>
      )}
      <Stack sx={{ mt: 4 }}>
        <Typography variant="body2" color="textSecondary">
          To book a class, they choose one at
          mapleandsprucefolkarts.com/upcoming-classes and enter the code at
          checkout. The code also works in our shop.
        </Typography>
      </Stack>
    </Box>
  );
}
