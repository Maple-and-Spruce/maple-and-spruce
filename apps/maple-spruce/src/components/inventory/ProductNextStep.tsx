'use client';

/**
 * ProductNextStep (#383): the "Next step" cell of the inventory pipeline.
 *
 * What it shows depends on the product's stage:
 * - Draft: what is missing before it can be sold, or that it is ready.
 * - In store: the Etsy decision, as two quick buttons.
 * - Etsy candidate: checklist progress ("3 of 7") with what is left, and
 *   Push to Etsy, disabled until the checklist is complete.
 * - On Etsy: a link to the listing.
 * - Etsy: no: a way to reconsider.
 * An estimated count gets "Mark counted" at any stage.
 */
import type { ReactNode } from 'react';
import {
  Box,
  Button,
  Chip,
  Link as MuiLink,
  Skeleton,
  Tooltip,
  Typography,
} from '@mui/material';
import LaunchIcon from '@mui/icons-material/Launch';
import {
  etsyDefaultsFor,
  getEtsyReadiness,
  getProductStage,
  getSellableGaps,
  type EtsyIntent,
  type EtsyTemplateIndex,
  type Product,
  type RequestState,
  type SellableArtist,
} from '@maple/ts/domain';

export interface PipelineActions {
  /** Etsy templates, for each candidate's checklist. */
  etsyTemplatesState: RequestState<EtsyTemplateIndex>;
  onSetEtsyIntent: (product: Product, intent: EtsyIntent) => void;
  onMarkCounted: (product: Product) => void;
  onPushToEtsy: (product: Product) => void;
  /** Products with a quick action in flight. */
  busyIds?: ReadonlySet<string>;
}

function lower(label: string): string {
  return label.charAt(0).toLowerCase() + label.slice(1);
}

function EtsyChecklist({
  product,
  actions,
  busy,
}: {
  product: Product;
  actions: PipelineActions;
  busy: boolean;
}) {
  const { etsyTemplatesState } = actions;
  if (etsyTemplatesState.status === 'idle' || etsyTemplatesState.status === 'loading') {
    return <Skeleton width={160} aria-label="Loading Etsy checklist" />;
  }
  if (etsyTemplatesState.status === 'error') {
    return (
      <Typography variant="caption" color="error">
        Could not load the Etsy templates
      </Typography>
    );
  }

  const readiness = getEtsyReadiness(
    product,
    etsyDefaultsFor(product, etsyTemplatesState.data)
  );
  const missing = readiness.checks.filter((c) => !c.met).map((c) => lower(c.label));
  const progress = `${readiness.metCount} of ${readiness.checks.length}`;

  return (
    <>
      <Tooltip title={readiness.ready ? 'Checklist complete' : `Still needs: ${missing.join('; ')}`}>
        <Chip
          size="small"
          label={progress}
          color={readiness.ready ? 'success' : 'default'}
          aria-label={`Etsy checklist ${progress}`}
        />
      </Tooltip>
      <Tooltip
        title={
          readiness.ready
            ? 'Create a draft listing on Etsy'
            : 'Finish the checklist before pushing to Etsy'
        }
      >
        <span style={{ flexShrink: 0 }}>
          <Button
            size="small"
            variant="contained"
            disabled={!readiness.ready || busy}
            onClick={() => actions.onPushToEtsy(product)}
          >
            Push to Etsy
          </Button>
        </span>
      </Tooltip>
      {!readiness.ready && (
        <Typography
          variant="caption"
          color="textSecondary"
          sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}
        >
          Needs {missing.join(', ')}
        </Typography>
      )}
    </>
  );
}

export function ProductNextStep({
  product,
  actions,
  artist,
}: {
  product: Product;
  actions: PipelineActions;
  /** The product's artist: a draft is not ready until the split is known. */
  artist?: SellableArtist;
}) {
  const stage = getProductStage(product);
  const busy = actions.busyIds?.has(product.id) ?? false;

  const markCounted = product.countVerified === false && (
    <Tooltip title="The count is an estimate. Mark it once counted by hand.">
      <span>
        <Button size="small" disabled={busy} onClick={() => actions.onMarkCounted(product)}>
          Mark counted
        </Button>
      </span>
    </Tooltip>
  );

  let body: ReactNode = null;
  switch (stage) {
    case 'draft': {
      const gaps = getSellableGaps(product, artist);
      body =
        gaps.length > 0 ? (
          <Typography variant="caption" color="textSecondary">
            Needs {gaps.map((g) => lower(g.label)).join(', ')}
          </Typography>
        ) : product.countVerified === false ? null : (
          <Typography variant="caption" sx={{ color: 'success.main' }}>
            Ready to sell
          </Typography>
        );
      break;
    }
    case 'inStore':
      body = (
        <>
          <Typography variant="caption" color="textSecondary">
            Etsy?
          </Typography>
          <Button size="small" disabled={busy} onClick={() => actions.onSetEtsyIntent(product, 'yes')}>
            Yes
          </Button>
          <Button size="small" disabled={busy} onClick={() => actions.onSetEtsyIntent(product, 'no')}>
            No
          </Button>
        </>
      );
      break;
    case 'etsyCandidate':
      body = <EtsyChecklist product={product} actions={actions} busy={busy} />;
      break;
    case 'onEtsy':
      body = product.etsyListingId ? (
        <MuiLink
          href={`https://www.etsy.com/listing/${product.etsyListingId}`}
          target="_blank"
          rel="noopener"
          sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}
        >
          View listing
          <LaunchIcon fontSize="inherit" />
        </MuiLink>
      ) : null;
      break;
    case 'etsyNo':
      body = (
        <Button
          size="small"
          disabled={busy}
          onClick={() => actions.onSetEtsyIntent(product, 'undecided')}
        >
          Reconsider for Etsy
        </Button>
      );
      break;
    // Discontinued products have no next step.
  }

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, height: '100%' }}>
      {body}
      {markCounted}
    </Box>
  );
}
