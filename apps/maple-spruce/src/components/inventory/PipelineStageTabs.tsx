'use client';

/**
 * PipelineStageTabs (#383): the inventory page's stages, each with a count.
 *
 * Draft, In store, Etsy candidates and On Etsy are the pipeline; Etsy: no is
 * the side track for products the shop has decided not to list, so it sits
 * last and quieter. "All", first,
 * keeps the everything-at-once view.
 */
import { Box, Skeleton, Tab, Tabs } from '@mui/material';
import {
  PRODUCT_STAGES,
  PRODUCT_STAGE_LABELS,
  type ProductStage,
  type RequestState,
} from '@maple/ts/domain';

export type StageTab = ProductStage | 'all';

export interface PipelineStageTabsProps {
  value: StageTab;
  onChange: (value: StageTab) => void;
  /** Counts per stage, once the products have loaded. */
  countsState: RequestState<Record<ProductStage, number>>;
  /** Products in no stage too (discontinued), for the All tab. */
  total?: number;
}

export function PipelineStageTabs({ value, onChange, countsState, total }: PipelineStageTabsProps) {
  const loaded = countsState.status === 'success';
  const label = (text: string, n: number | undefined) =>
    loaded && n !== undefined ? `${text} (${n})` : text;

  const busy = !loaded && countsState.status !== 'error';

  return (
    <Box
      aria-busy={busy}
      sx={{ display: 'flex', alignItems: 'center', mb: 2, borderBottom: 1, borderColor: 'divider' }}
    >
      <Tabs
        value={value}
        onChange={(_e, next: StageTab) => onChange(next)}
        variant="scrollable"
        allowScrollButtonsMobile
        aria-label="Inventory stages"
        sx={{ flex: 1, minWidth: 0 }}
      >
        <Tab value="all" label={label('All', total)} />
        {PRODUCT_STAGES.map((stage) => (
          <Tab
            key={stage}
            value={stage}
            label={label(PRODUCT_STAGE_LABELS[stage], loaded ? countsState.data[stage] : undefined)}
            sx={stage === 'etsyNo' ? { color: 'text.disabled' } : undefined}
          />
        ))}
      </Tabs>
      {busy && <Skeleton width={80} sx={{ ml: 2 }} aria-label="Loading counts" />}
    </Box>
  );
}
