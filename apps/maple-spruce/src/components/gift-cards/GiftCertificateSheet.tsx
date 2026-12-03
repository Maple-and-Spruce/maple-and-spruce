'use client';

import { Alert, Box, Skeleton, Stack, Typography } from '@mui/material';
import type { RequestState } from '@maple/ts/domain';
import type { GetCertificateBatchResponse } from '@maple/ts/firebase/api-types';
import { certificateHeadline, GIFT_CERTIFICATE_DESIGNS } from './certificate-designs';
import { GiftCertificatePrintPages } from './GiftCertificatePrintPages';

/**
 * A printed batch (#314): on screen, a preview of every certificate; when
 * printed, one certificate per US Letter sheet and nothing else.
 */
export function GiftCertificateSheet({
  batchState,
}: {
  batchState: RequestState<GetCertificateBatchResponse>;
}) {
  if (batchState.status === 'error') {
    return (
      <Alert severity="error">
        Couldn&apos;t load the certificates: {batchState.error}
      </Alert>
    );
  }

  if (batchState.status !== 'success') {
    return (
      <Box aria-busy="true" aria-label="Loading the certificates">
        <Skeleton variant="rectangular" sx={{ width: '612pt', maxWidth: '100%', height: '792pt' }} />
      </Box>
    );
  }

  const batch = batchState.data;
  if (batch.certificates.length === 0) {
    return <Typography color="textSecondary">This batch has no certificates.</Typography>;
  }

  const design = GIFT_CERTIFICATE_DESIGNS[batch.design];
  const headline = certificateHeadline(batch);
  return (
    <Stack spacing={3} sx={{ alignItems: 'flex-start' }} aria-label="Certificate preview">
      {batch.certificates.length > 1 && (
        <Typography color="textSecondary">
          {batch.certificates.length} certificates, one per page.
        </Typography>
      )}
      <GiftCertificatePrintPages
        certificates={batch.certificates.map((certificate) => ({
          key: certificate.giftCardId,
          design,
          kind: batch.kind,
          headline,
          code: certificate.code,
        }))}
      />
    </Stack>
  );
}
