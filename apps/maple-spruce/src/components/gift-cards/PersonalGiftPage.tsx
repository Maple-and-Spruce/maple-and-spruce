'use client';

import { Box } from '@mui/material';
import { QRCodeSVG } from 'qrcode.react';
import { GIFT_CERTIFICATE_CLASSES_URL } from '@maple/ts/domain';
import {
  CERTIFICATE_SMALL_PRINT,
  type GiftCertificateDesign,
} from './certificate-designs';
import { CERTIFICATE_COLORS, CERTIFICATE_SERIF } from './certificate-style';
import { Code128Barcode } from './Code128Barcode';
import { formatGiftCardCode } from './format';

/** What the buyer wrote, and a picture of the class they chose. */
export interface PersonalGiftDetails {
  recipientName?: string;
  fromName?: string;
  message?: string;
  /** Class vouchers only. */
  imageUrl?: string;
  imageAlt?: string;
}

interface PersonalGiftPageProps extends PersonalGiftDetails {
  design: GiftCertificateDesign;
  /** A gift card shows its value; a class voucher, the class. */
  kind: 'amount' | 'class';
  /** "$50", or the class type's name. */
  headline: string;
  /** The full code. Shown in groups, and as a barcode for the register. */
  code: string;
}

/** "To Olive, from Robin", with whichever names there are. */
export function giftNamesLine(names: Pick<PersonalGiftDetails, 'recipientName' | 'fromName'>): string {
  const to = names.recipientName?.trim();
  const from = names.fromName?.trim();
  if (to && from) return `To ${to}, from ${from}`;
  if (to) return `To ${to}`;
  return from ? `From ${from}` : '';
}

/**
 * The gift a buyer prints at home: one US Letter page with the names and the
 * note on it. The shop's own printed stock is `GiftCertificatePage`.
 *
 * Mostly white or pale, so it does not empty a home printer.
 * Customer copy: plain words, no em dashes.
 */
export function PersonalGiftPage({
  design,
  kind,
  headline,
  code,
  recipientName,
  fromName,
  message,
  imageUrl,
  imageAlt,
}: PersonalGiftPageProps) {
  const isClass = kind === 'class';
  const names = giftNamesLine({ recipientName, fromName });
  return (
    <Box
      component="article"
      aria-label={isClass ? `Class voucher, ${headline}` : `Gift card, ${headline}`}
      sx={{
        width: '612pt',
        height: '792pt',
        boxSizing: 'border-box',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        bgcolor: isClass ? '#FFFFFF' : CERTIFICATE_COLORS.paper,
        color: CERTIFICATE_COLORS.brown,
        fontFamily: CERTIFICATE_SERIF,
        printColorAdjust: 'exact',
        WebkitPrintColorAdjust: 'exact',
        breakInside: 'avoid',
        '& p': { m: 0 },
      }}
    >
      {isClass && imageUrl ? (
        <Box
          component="img"
          src={imageUrl}
          alt={imageAlt ?? ''}
          sx={{ width: '100%', height: '240pt', objectFit: 'cover', flexShrink: 0 }}
        />
      ) : (
        <Box
          component="img"
          src={design.photoSrc}
          alt={design.photoAlt}
          sx={{ height: '210pt', mt: '28pt', objectFit: 'contain', flexShrink: 0 }}
        />
      )}

      <Box
        sx={{
          flexGrow: 1,
          minHeight: 0,
          px: '56pt',
          pt: '20pt',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '10pt',
          textAlign: 'center',
        }}
      >
        {names && (
          <Box component="p" sx={{ fontSize: '17pt', overflowWrap: 'anywhere' }}>
            {names}
          </Box>
        )}
        {isClass ? (
          <>
            <Box component="p" sx={{ fontSize: '18pt', color: CERTIFICATE_COLORS.sage }}>
              You are going to make something!
            </Box>
            <Box component="p" sx={{ fontWeight: 700, fontSize: '36pt', lineHeight: 1.1, textWrap: 'balance' }}>
              {headline}
            </Box>
            <Box component="p" sx={{ fontSize: '15pt', lineHeight: 1.4, textWrap: 'balance' }}>
              This voucher is good for one class. Pick any date you like. Materials are included.
            </Box>
          </>
        ) : (
          <>
            <Box component="p" sx={{ fontWeight: 700, fontSize: '56pt', lineHeight: 1 }}>
              {headline}
            </Box>
            <Box component="p" sx={{ fontWeight: 700, fontSize: '28pt', lineHeight: 1.1 }}>
              Gift Card
            </Box>
            <Box component="p" sx={{ fontSize: '15pt', color: CERTIFICATE_COLORS.sage }}>
              For a class or something handmade from our shop
            </Box>
          </>
        )}
        {message && (
          <Box
            component="p"
            sx={{
              // A long note is set smaller so the code always fits under it.
              fontSize: message.length > 140 ? '12pt' : '16pt',
              lineHeight: 1.35,
              fontStyle: 'italic',
              // Line breaks are kept, up to what the page has room for.
              whiteSpace: 'pre-line',
              overflowWrap: 'anywhere',
              maxHeight: '84pt',
              overflow: 'hidden',
            }}
          >
            {message}
          </Box>
        )}
      </Box>

      <Box sx={{ textAlign: 'center', flexShrink: 0, '& svg': { display: 'block', mx: 'auto' } }}>
        <Box component="p" sx={{ fontSize: '13pt' }}>
          {isClass ? 'Class voucher code' : 'Gift card code'}
        </Box>
        <Box component="p" sx={{ fontWeight: 700, fontSize: '22pt', letterSpacing: '0.04em', mb: '6pt' }}>
          {formatGiftCardCode(code)}
        </Box>
        <Code128Barcode
          value={code}
          height={44}
          barWidth={2}
          color={CERTIFICATE_COLORS.brown}
          label="Barcode for the register"
        />
      </Box>

      <Box
        sx={{
          flexShrink: 0,
          px: '44pt',
          pt: '14pt',
          pb: '10pt',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: '13pt',
          lineHeight: 1.35,
        }}
      >
        <Box>
          <strong>Maple &amp; Spruce</strong>
          <br />
          688 Beulah Rd, Morgantown
          <br />
          304-314-4506
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '10pt' }}>
          <Box sx={{ width: '120pt', textAlign: 'right' }}>
            {isClass ? 'Scan to pick your date' : 'Scan to see our classes'}
          </Box>
          <Box
            sx={{
              width: '72pt',
              height: '72pt',
              p: '4pt',
              boxSizing: 'border-box',
              bgcolor: '#FFFFFF',
              '& svg': { width: '100%', height: '100%', display: 'block' },
            }}
          >
            <QRCodeSVG
              value={GIFT_CERTIFICATE_CLASSES_URL}
              level="M"
              marginSize={0}
              title="QR code to the upcoming classes page"
            />
          </Box>
        </Box>
      </Box>
      <Box component="p" sx={{ flexShrink: 0, textAlign: 'center', fontSize: '10pt', pb: '18pt', color: CERTIFICATE_COLORS.sage }}>
        {CERTIFICATE_SMALL_PRINT}
      </Box>
    </Box>
  );
}
