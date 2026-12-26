'use client';

import { useMemo, useState } from 'react';
import {
  Box,
  Skeleton,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import { borders, colors, fonts, text } from '@maple/react/theme';
import {
  SALES_PERIODS,
  type RequestState,
  type SalesPeriod,
  type SalesSummary,
} from '@maple/ts/domain';
import {
  DashboardCard,
  DashboardCardEmpty,
  DashboardCardError,
  DashboardChip,
  dashboardColors,
} from './DashboardCard';
import {
  SALES_PERIOD_LABELS,
  buildSalesView,
  formatAsOf,
  type DeltaTone,
  type SalesDelta,
  type SalesView,
} from './sales-view';

/** This period's bars, and the ones they are compared with. */
const CURRENT_BAR = colors.sageGreenDark;
const PREVIOUS_BAR = colors.creamDark;

const PAD_X = 2.5;
const ONE_COLUMN = '@container (max-width: 580px)';

const CHIP_TONE: Record<DeltaTone, 'paid' | 'failed' | 'neutral'> = {
  up: 'paid',
  down: 'failed',
  flat: 'neutral',
};
const DELTA_INK: Record<DeltaTone, string> = {
  up: dashboardColors.green,
  down: dashboardColors.clay,
  flat: text.secondary,
};

/** For screen readers only. */
const visuallyHidden = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
} as const;

const numeric = {
  fontFamily: fonts.button,
  fontVariantNumeric: 'tabular-nums',
} as const;

export interface SalesCardProps {
  salesState: RequestState<{ summary: SalesSummary; asOf: Date }>;
}

/** An arrow reads as "black up-pointing triangle", so the words go beside it. */
function DeltaText({ delta }: { delta: SalesDelta }) {
  return (
    <>
      <span aria-hidden="true">{delta.text}</span>
      <Box component="span" sx={visuallyHidden}>
        {delta.spoken}
      </Box>
    </>
  );
}

function Headline({ view }: { view: SalesView }) {
  return (
    <Box>
      <Typography color="textSecondary" sx={{ fontSize: 14 }}>
        {view.netLabel}
      </Typography>
      <Typography
        data-testid="net-sales"
        sx={{ ...numeric, fontSize: 32, fontWeight: 700, lineHeight: 1.15, color: colors.brownDark }}
      >
        {view.net}
      </Typography>
      <Box
        sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1, rowGap: 0.25, mt: 0.5 }}
      >
        <Box component="span" sx={{ position: 'relative', display: 'inline-flex' }}>
          <Box component="span" aria-hidden="true" sx={{ display: 'inline-flex' }}>
            <DashboardChip label={view.delta.text} tone={CHIP_TONE[view.delta.tone]} />
          </Box>
          <Box component="span" sx={visuallyHidden}>
            {view.delta.spoken}
          </Box>
        </Box>
        <Typography component="span" color="textSecondary" sx={{ fontSize: 13 }}>
          {view.versus}
        </Typography>
      </Box>
    </Box>
  );
}

/** One hue: the names and amounts say which is which, so colour need not. */
function Split({ split }: { split: SalesView['split'] }) {
  return (
    <Box
      component="ul"
      aria-label="Net sales by area"
      sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}
    >
      {split.map((row) => (
        <Box component="li" key={row.category}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, fontSize: 13.5, lineHeight: 1.3 }}>
            <span>{row.label}</span>
            <Box component="span" sx={numeric}>
              {row.amount}
            </Box>
          </Box>
          <Box
            aria-hidden="true"
            sx={{ height: 5, mt: 0.25, borderRadius: 3, bgcolor: colors.creamLight, overflow: 'hidden' }}
          >
            <Box sx={{ height: '100%', width: `${row.percent}%`, bgcolor: colors.sageGreen, borderRadius: 3 }} />
          </Box>
        </Box>
      ))}
    </Box>
  );
}

function LegendKey({ color, label }: { color: string; label: string }) {
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
      <Box
        component="span"
        aria-hidden="true"
        sx={{ width: 10, height: 10, borderRadius: '3px', bgcolor: color }}
      />
      {label}
    </Box>
  );
}

function BarTooltip({ bar }: { bar: SalesView['bars'][number] }) {
  return (
    <Box sx={{ ...numeric, fontSize: 12.5 }}>
      {bar.currentText !== null && (
        <div>
          {bar.name}: <strong>{bar.currentText}</strong>
        </div>
      )}
      {bar.previousText !== null && (
        <div>
          {bar.previousName}: {bar.previousText}
        </div>
      )}
    </Box>
  );
}

const AXIS_WIDTH = 46;

function Chart({ view }: { view: SalesView }) {
  const gap = view.bars.length > 14 ? '2px' : '8px';
  const bar = (percent: number, color: string) => (
    <Box
      sx={{
        flex: 1,
        maxWidth: 14,
        minWidth: 0,
        height: `${percent}%`,
        bgcolor: color,
        borderRadius: '3px 3px 0 0',
      }}
    />
  );
  return (
    <Box sx={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column' }}>
      <Box
        role="img"
        aria-label={view.chartLabel}
        sx={{ display: 'flex', flex: 1, minHeight: 120, [ONE_COLUMN]: { flex: 'none', height: 160 } }}
      >
        <Box
          sx={{
            ...numeric,
            width: AXIS_WIDTH,
            pr: 1,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            textAlign: 'right',
            fontSize: 11.5,
            lineHeight: 1,
            color: text.secondary,
          }}
        >
          <span>{view.axisTop}</span>
          <span>{view.axisMid}</span>
          <span>$0</span>
        </Box>
        <Box
          sx={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            gap,
            borderTop: `1px solid ${borders.subtle}`,
            borderBottom: `1px solid ${colors.creamDark}`,
            background: `linear-gradient(${colors.creamLight}, ${colors.creamLight}) 0 50% / 100% 1px no-repeat`,
          }}
        >
          {view.bars.map((b) => {
            const column = (
              <Box
                data-testid="sales-bar"
                sx={{
                  flex: 1,
                  minWidth: 0,
                  height: '100%',
                  display: 'flex',
                  alignItems: 'flex-end',
                  justifyContent: 'center',
                  gap: view.bars.length > 14 ? '1px' : '2px',
                  '&:hover': { bgcolor: 'action.hover' },
                }}
              >
                {bar(b.currentPercent, CURRENT_BAR)}
                {bar(b.previousPercent, PREVIOUS_BAR)}
              </Box>
            );
            // A day that has not come has nothing to say.
            if (b.currentText === null && b.previousText === null) {
              return <Box key={b.key} sx={{ flex: 1, minWidth: 0 }} />;
            }
            return (
              <Tooltip key={b.key} title={<BarTooltip bar={b} />} placement="top">
                {column}
              </Tooltip>
            );
          })}
        </Box>
      </Box>
      <Box
        aria-hidden="true"
        sx={{
          ...numeric,
          display: 'flex',
          gap,
          ml: `${AXIS_WIDTH}px`,
          mt: 0.5,
          height: 14,
          fontSize: 11,
          lineHeight: '14px',
          color: text.secondary,
        }}
      >
        {view.bars.map((b) => (
          <Box
            component="span"
            key={b.key}
            sx={{ flex: 1, minWidth: 0, display: 'flex', justifyContent: 'center', whiteSpace: 'nowrap' }}
          >
            {b.axisLabel}
          </Box>
        ))}
      </Box>
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          columnGap: 2,
          ml: `${AXIS_WIDTH}px`,
          mt: 0.75,
          fontSize: 13,
          color: text.secondary,
        }}
      >
        <LegendKey color={CURRENT_BAR} label={view.currentRange} />
        <LegendKey color={PREVIOUS_BAR} label={view.previousRange} />
      </Box>
      <Box sx={visuallyHidden}>
        <table>
          <caption>{view.chartLabel}</caption>
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Net sales</th>
              <th scope="col">Compared with</th>
              <th scope="col">Net sales then</th>
            </tr>
          </thead>
          <tbody>
            {view.bars
              .filter((b) => b.currentText !== null || b.previousText !== null)
              .map((b) => (
                <tr key={b.key}>
                  <th scope="row">{b.name}</th>
                  <td>{b.currentText}</td>
                  <td>{b.previousName}</td>
                  <td>{b.previousText}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </Box>
    </Box>
  );
}

function Tiles({ tiles }: { tiles: SalesView['tiles'] }) {
  return (
    <Box
      component="dl"
      sx={{
        m: 0,
        px: PAD_X,
        py: 1,
        display: 'grid',
        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
        gap: 2,
        borderTop: `1px solid ${borders.subtle}`,
      }}
    >
      {tiles.map((tile) => (
        <Box key={tile.label} sx={{ minWidth: 0 }}>
          <Typography component="dt" color="textSecondary" noWrap sx={{ fontSize: 13 }}>
            {tile.label}
          </Typography>
          <Box
            component="dd"
            sx={{ ...numeric, m: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 1 }}
          >
            <Box component="span" sx={{ fontSize: 18, fontWeight: 700, color: colors.brownDark }}>
              {tile.value}
            </Box>
            <Box
              component="span"
              sx={{ position: 'relative', fontSize: 12.5, fontWeight: 600, color: DELTA_INK[tile.delta.tone] }}
            >
              <DeltaText delta={tile.delta} />
            </Box>
          </Box>
        </Box>
      ))}
    </Box>
  );
}

/** Shaped like the card: a headline and rows beside a chart, tiles below. */
function SalesSkeleton() {
  return (
    <Box
      aria-busy="true"
      aria-label="Loading"
      sx={{ px: PAD_X, pt: 1, flex: 1, display: 'flex', flexDirection: 'column', gap: 2, pb: 2 }}
    >
      <Box sx={{ display: 'flex', gap: 3, flex: 1, [ONE_COLUMN]: { flexDirection: 'column' } }}>
        <Box sx={{ width: 210, [ONE_COLUMN]: { width: 'auto' } }}>
          <Skeleton width={120} />
          <Skeleton width={160} height={44} />
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={30} />
          ))}
        </Box>
        <Skeleton variant="rounded" sx={{ flex: 1, height: 'auto', [ONE_COLUMN]: { flex: 'none', height: 160 } }} />
      </Box>
      <Skeleton variant="rounded" height={44} />
    </Box>
  );
}

function SalesBody({ view }: { view: SalesView }) {
  if (view.empty) return <DashboardCardEmpty message={view.emptyMessage} />;
  return (
    <>
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          gap: 3,
          px: PAD_X,
          pb: 1.25,
          [ONE_COLUMN]: { flexDirection: 'column', gap: 2 },
        }}
      >
        <Box
          sx={{
            width: 210,
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 1.25,
            [ONE_COLUMN]: { width: 'auto' },
          }}
        >
          <Headline view={view} />
          <Split split={view.split} />
          {view.refundsByAmount && (
            <Typography color="textSecondary" sx={{ fontSize: 12.5, lineHeight: 1.3 }}>
              {view.refundsByAmount} also refunded, not taken out of net sales
            </Typography>
          )}
        </Box>
        <Chart view={view} />
      </Box>
      <Tiles tiles={view.tiles} />
    </>
  );
}

/**
 * Sales (#235): what Maple & Spruce's Square account took, against the same
 * stretch of the period before. What each number means is in
 * `libs/ts/domain/src/lib/sales-summary.ts`.
 */
export function SalesCard({ salesState }: SalesCardProps) {
  const [period, setPeriod] = useState<SalesPeriod>('month');
  const view = useMemo(
    () =>
      salesState.status === 'success'
        ? buildSalesView(salesState.data.summary[period], salesState.data.asOf)
        : null,
    [salesState, period]
  );

  let body;
  if (salesState.status === 'error') {
    body = <DashboardCardError message={`Couldn't load sales: ${salesState.error}`} />;
  } else if (view) {
    body = <SalesBody view={view} />;
  } else {
    body = <SalesSkeleton />;
  }

  return (
    <DashboardCard
      title="Sales"
      span={2}
      action={
        <ToggleButtonGroup
          exclusive
          size="small"
          aria-label="Period"
          value={period}
          onChange={(_event, next: SalesPeriod | null) => next && setPeriod(next)}
          sx={{
            flexShrink: 0,
            '& .MuiToggleButton-root': {
              fontFamily: fonts.button,
              fontSize: 13,
              lineHeight: 1.2,
              textTransform: 'none',
              px: 1.5,
              py: 0.75,
            },
          }}
        >
          {SALES_PERIODS.map((p) => (
            <ToggleButton key={p} value={p}>
              {SALES_PERIOD_LABELS[p]}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      }
      footer={
        <>
          <span>Maple &amp; Spruce&rsquo;s Square account only. Music Together is not included.</span>
          {salesState.status === 'success' && (
            <Box component="span" sx={{ flexShrink: 0 }}>
              As of {formatAsOf(salesState.data.asOf)}
            </Box>
          )}
        </>
      }
    >
      {body}
    </DashboardCard>
  );
}
