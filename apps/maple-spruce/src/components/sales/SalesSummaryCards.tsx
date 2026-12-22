'use client';

import { Box, Paper, Skeleton, Typography } from '@mui/material';
import type { RequestState, Sale } from '@maple/ts/domain';

interface SalesSummaryCardsProps {
  salesState: RequestState<Sale[]>;
}

function formatCurrency(amount: number): string {
  return amount.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
  });
}

/**
 * Totals for the sales in view. While they load, or if they cannot, there are
 * no totals: $0.00 would read as "nothing sold, nobody owed".
 */
export function SalesSummaryCards({ salesState }: SalesSummaryCardsProps) {
  if (salesState.status === 'error') return null;
  const known = salesState.status === 'success';
  const sales = known ? salesState.data : [];
  const totalRevenue = sales.reduce((sum, s) => sum + s.salePrice, 0);
  const totalCommission = sales.reduce((sum, s) => sum + s.commission, 0);
  const totalArtistEarnings = sales.reduce(
    (sum, s) => sum + s.artistEarnings,
    0
  );
  const cards: { label: string; value: string; sub?: string }[] = [
    {
      label: 'Total revenue',
      value: formatCurrency(totalRevenue),
      sub: `${sales.length} sale${sales.length === 1 ? '' : 's'}`,
    },
    { label: 'Store commission', value: formatCurrency(totalCommission) },
    { label: 'Owed to artists', value: formatCurrency(totalArtistEarnings) },
  ];

  return (
    <Box
      aria-busy={!known}
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' },
        gap: 2,
        mb: 3,
      }}
    >
      {cards.map((c) => (
        <Paper key={c.label} variant="outlined" sx={{ p: 2 }}>
          <Typography variant="overline" color="textSecondary">
            {c.label}
          </Typography>
          <Typography variant="h4" component="div" sx={{ mt: 0.5 }}>
            {known ? c.value : <Skeleton width="60%" />}
          </Typography>
          {known && c.sub && (
            <Typography variant="caption" color="textSecondary">
              {c.sub}
            </Typography>
          )}
        </Paper>
      ))}
    </Box>
  );
}
