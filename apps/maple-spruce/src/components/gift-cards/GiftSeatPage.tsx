'use client';

import { Box } from '@mui/material';
import type { GetGiftSeatResponse } from '@maple/ts/firebase/api-types';
import { CERTIFICATE_SPRIG_SRC } from './certificate-designs';
import { CERTIFICATE_COLORS, CERTIFICATE_SERIF } from './certificate-style';

/**
 * The card for a class seat given as a gift: one US Letter page. Unlike a gift
 * card or voucher there is no code, since the seat is already booked.
 *
 * Mostly white, so it does not empty a home printer.
 * Customer copy: plain words, no em dashes.
 */
export function GiftSeatPage({ seat }: { seat: GetGiftSeatResponse }) {
  return (
    <Box
      component="article"
      aria-label={`Saved seat for ${seat.recipientName}`}
      sx={{
        width: '612pt',
        height: '792pt',
        boxSizing: 'border-box',
        overflow: 'hidden',
        p: '22pt',
        bgcolor: '#FFFFFF',
        color: CERTIFICATE_COLORS.brown,
        fontFamily: CERTIFICATE_SERIF,
        printColorAdjust: 'exact',
        WebkitPrintColorAdjust: 'exact',
        breakInside: 'avoid',
        '& p': { m: 0 },
      }}
    >
      <Box
        sx={{
          height: '100%',
          boxSizing: 'border-box',
          border: `3pt solid ${CERTIFICATE_COLORS.sage}`,
          borderRadius: '20pt',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          pb: '22pt',
        }}
      >
        {seat.imageUrl ? (
          <Box
            component="img"
            src={seat.imageUrl}
            alt=""
            sx={{ width: '100%', height: '200pt', objectFit: 'cover', flexShrink: 0 }}
          />
        ) : (
          <Box
            component="img"
            src={CERTIFICATE_SPRIG_SRC}
            alt=""
            sx={{ height: '130pt', mt: '30pt', objectFit: 'contain', flexShrink: 0 }}
          />
        )}

        <Box
          sx={{
            flexGrow: 1,
            minHeight: 0,
            width: '100%',
            boxSizing: 'border-box',
            px: '44pt',
            pt: '22pt',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '14pt',
          }}
        >
          <Box
            component="p"
            sx={{
              fontWeight: 700,
              fontSize: seat.recipientName.length > 24 ? '24pt' : '34pt',
              lineHeight: 1.15,
              textWrap: 'balance',
              overflowWrap: 'anywhere',
            }}
          >
            We saved you a seat, {seat.recipientName}
          </Box>

          <Box
            sx={{
              width: '100%',
              boxSizing: 'border-box',
              maxWidth: '400pt',
              bgcolor: CERTIFICATE_COLORS.paper,
              borderRadius: '14pt',
              p: '18pt',
              display: 'flex',
              flexDirection: 'column',
              gap: '5pt',
              fontSize: '17pt',
              lineHeight: 1.3,
            }}
          >
            <Box component="p" sx={{ fontWeight: 700, fontSize: '22pt', textWrap: 'balance' }}>
              {seat.className}
            </Box>
            <p>{seat.classDate}</p>
            {seat.classTime && <p>{seat.classTime}</p>}
            <Box
              sx={{
                borderTop: `1.5pt dashed ${CERTIFICATE_COLORS.sage}`,
                mt: '6pt',
                pt: '9pt',
                fontSize: '14pt',
              }}
            >
              <p>It is all paid for. Just come!</p>
              {seat.whatToBring && (
                <Box
                  component="p"
                  sx={{ maxHeight: '54pt', overflow: 'hidden', overflowWrap: 'anywhere' }}
                >
                  Please bring: {seat.whatToBring}
                </Box>
              )}
            </Box>
          </Box>

          {seat.message && (
            <Box
              component="p"
              sx={{
                // A long note is set smaller so the page never overflows.
                fontSize: seat.message.length > 140 ? '12pt' : '17pt',
                lineHeight: 1.35,
                fontStyle: 'italic',
                whiteSpace: 'pre-line',
                overflowWrap: 'anywhere',
                maxHeight: '92pt',
                overflow: 'hidden',
              }}
            >
              {seat.message}
            </Box>
          )}
          <Box component="p" sx={{ fontSize: '17pt', overflowWrap: 'anywhere' }}>
            From {seat.fromName}
          </Box>
        </Box>

        <Box sx={{ flexShrink: 0, fontSize: '13pt', lineHeight: 1.45 }}>
          <strong>Maple &amp; Spruce</strong>, 688 Beulah Rd, Morgantown
          <br />
          Need a different day? Text us at 304-314-4506.
        </Box>
      </Box>
    </Box>
  );
}
