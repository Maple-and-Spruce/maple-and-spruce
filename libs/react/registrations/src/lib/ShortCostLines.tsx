'use client';

import type { ReactElement, ReactNode } from 'react';
import { Box, Button, Skeleton, Typography } from '@mui/material';
import { formatCentsAsDollars } from '@maple/ts/domain';
import type { CalculateRegistrationCostResponse } from '@maple/ts/firebase/api-types';
import { shortFormTokens as t } from './short-form-theme';

interface ShortCostLinesProps {
  /** The server's answer, or null until the first one arrives. */
  cost: CalculateRegistrationCostResponse | null;
  /** A new price is on its way. */
  updating: boolean;
  /** The last price request failed. */
  failed: boolean;
  onRetry: () => void;
  /** Private hours are priced once for the whole group. */
  forGroup?: boolean;
}

/**
 * What it costs, as plain lines. Every number, the number of people included,
 * comes from the server's response, so it cannot disagree with the price.
 */
export function ShortCostLines({
  cost,
  updating,
  failed,
  onRetry,
  forGroup = false,
}: ShortCostLinesProps): ReactElement {
  if (failed) {
    return (
      <Box role="alert">
        <Typography variant="body1" sx={{ mb: 1 }}>
          We couldn&apos;t load the price. Check your connection and try again.
        </Typography>
        <Button variant="outlined" onClick={onRetry}>
          Try again
        </Button>
      </Box>
    );
  }

  if (!cost) {
    return (
      <Box aria-busy="true" aria-label="Loading the price">
        <Skeleton height={32} />
        <Skeleton height={32} />
        <Skeleton height={44} />
      </Box>
    );
  }

  return (
    <Box
      aria-busy={updating}
      data-testid="short-cost-lines"
      sx={{
        borderTop: `1px solid ${t.rule}`,
        pt: 1.5,
        opacity: updating ? 0.5 : 1,
      }}
    >
      <Line label={peopleLabel(cost, forGroup)}>
        {formatCentsAsDollars(cost.originalCostCents)}
      </Line>
      {cost.discountAmountCents > 0 && (
        <Line label={cost.discountDescription || 'Discount'}>
          −{formatCentsAsDollars(cost.discountAmountCents)}
        </Line>
      )}
      {cost.taxAmountCents > 0 && (
        <Line label={`WV sales tax (${cost.taxRatePercent}%)`}>
          {formatCentsAsDollars(cost.taxAmountCents)}
        </Line>
      )}
      <Line label="Total" total>
        {formatCentsAsDollars(cost.totalCents)}
      </Line>
    </Box>
  );
}

function peopleLabel(
  cost: CalculateRegistrationCostResponse,
  forGroup: boolean
): string {
  if (forGroup) return 'Your group';
  if (cost.quantity === 1) return '1 person';
  return `${cost.quantity} people, ${formatCentsAsDollars(cost.pricePerItemCents)} each`;
}

function Line({
  label,
  total = false,
  children,
}: {
  label: string;
  total?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        gap: 2,
        py: 0.5,
        ...(total
          ? { borderTop: `1px solid ${t.rule}`, mt: 1, pt: 1.5 }
          : {}),
      }}
    >
      <Typography
        component="span"
        sx={{
          fontSize: total ? 20 : 16,
          color: total ? 'text.primary' : 'text.secondary',
          fontWeight: total ? 700 : 400,
        }}
      >
        {label}
      </Typography>
      <Typography
        component="span"
        sx={{
          fontSize: total ? 20 : 16,
          fontWeight: total ? 700 : 400,
          whiteSpace: 'nowrap',
        }}
      >
        {children}
      </Typography>
    </Box>
  );
}
