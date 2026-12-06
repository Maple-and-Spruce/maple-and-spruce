'use client';

/**
 * InventoryImport (#382): bulk import from the walkthrough CSV.
 *
 * The file is read in the browser and previewed before anything is written:
 * each row shows whether it will be ready to sell or stay a draft, and why.
 * Importing creates drafts only; nothing reaches Square until "Make ready
 * drafts sellable" on the inventory page. Rows already imported (by their
 * `folder/item_id` key) are skipped, so the same file can be imported twice.
 */
import { useMemo, useState, type ChangeEvent } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  List,
  ListItem,
  ListItemText,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import {
  IMPORT_DRAFT_REASON_LABELS,
  buildImportPreview,
  errorMessageFor,
  formatPrice,
  parseInventoryCsv,
  type Artist,
  type Category,
  type ImportPreviewRow,
  type ImportProductInput,
  type ParsedImport,
  type Product,
  type RequestState,
} from '@maple/ts/domain';
import type { ImportProductsResponse } from '@maple/ts/firebase/api-types';

export interface InventoryImportProps {
  productsState: RequestState<Product[]>;
  artistsState: RequestState<Artist[]>;
  categoriesState: RequestState<Category[]>;
  onImport: (products: ImportProductInput[]) => Promise<ImportProductsResponse>;
}

type ImportPhase =
  | { status: 'idle' }
  | { status: 'importing' }
  | { status: 'done'; result: ImportProductsResponse }
  | { status: 'error'; message: string };

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function makerText(row: ImportPreviewRow): string {
  const { maker } = row;
  if (maker.kind === 'unknown') return 'Unknown';
  const name = maker.kind === 'matched' ? maker.artist.name : maker.name;
  return maker.certain ? name : `${name}?`;
}

function OutcomeCell({ row }: { row: ImportPreviewRow }) {
  const { outcome } = row;
  if (outcome.kind === 'skip') return <Chip size="small" label="Already imported" />;
  if (outcome.kind === 'ready') return <Chip size="small" color="success" label="Ready" />;
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
      <Chip size="small" color="warning" label="Draft" />
      <Typography variant="caption" color="textSecondary" component="span">
        {outcome.reasons.map((r) => IMPORT_DRAFT_REASON_LABELS[r]).join(', ')}
      </Typography>
    </Box>
  );
}

export function InventoryImport({
  productsState,
  artistsState,
  categoriesState,
  onImport,
}: InventoryImportProps) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [phase, setPhase] = useState<ImportPhase>({ status: 'idle' });

  const loaded =
    productsState.status === 'success' &&
    artistsState.status === 'success' &&
    categoriesState.status === 'success';

  const preview = useMemo(() => {
    if (!parsed || !loaded) return null;
    const existingKeys = new Set(
      productsState.data.map((p) => p.importKey).filter((k): k is string => !!k)
    );
    return buildImportPreview(
      parsed.rows,
      artistsState.data,
      categoriesState.data,
      existingKeys
    );
  }, [parsed, loaded, productsState, artistsState, categoriesState]);

  if (
    productsState.status === 'error' ||
    artistsState.status === 'error' ||
    categoriesState.status === 'error'
  ) {
    return (
      <Alert severity="error">
        Could not load the products, artists and categories the import checks against.
      </Alert>
    );
  }

  if (!loaded) {
    return (
      <Box aria-busy="true" aria-label="Loading inventory">
        <Skeleton variant="rectangular" height={56} sx={{ mb: 2 }} />
        <Skeleton variant="rectangular" height={240} />
      </Box>
    );
  }

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFileName(file.name);
    setPhase({ status: 'idle' });
    setParsed(parseInventoryCsv(await file.text()));
  };

  const toCreate = preview?.rows.flatMap((r) => (r.product ? [r.product] : [])) ?? [];

  const handleImport = async () => {
    setPhase({ status: 'importing' });
    try {
      const result = await onImport(toCreate);
      setPhase({ status: 'done', result });
    } catch (error) {
      setPhase({ status: 'error', message: errorMessageFor(error, 'Could not import') });
    }
  };

  const busy = phase.status === 'importing';

  return (
    <>
      <Typography color="textSecondary" sx={{ mb: 2 }}>
        Choose the walkthrough CSV. Every row becomes a draft; nothing goes to Square until
        you make the ready drafts sellable from the inventory page. Rows already imported
        are skipped.
      </Typography>

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 3 }}>
        <Button component="label" variant="outlined" startIcon={<UploadFileIcon />} disabled={busy}>
          Choose CSV
          <input
            type="file"
            accept=".csv,text/csv"
            hidden
            aria-label="CSV file"
            onChange={handleFile}
          />
        </Button>
        {fileName && <Typography>{fileName}</Typography>}
      </Box>

      {parsed && parsed.errors.length > 0 && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {parsed.errors.map((e) => (
            <div key={e}>{e}</div>
          ))}
        </Alert>
      )}

      {preview && preview.rows.length > 0 && (
        <>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, mb: 2 }}>
            <Typography sx={{ flex: 1 }}>
              {plural(preview.counts.ready, 'row')} ready to sell,{' '}
              {plural(preview.counts.draft, 'row')} will stay drafts,{' '}
              {plural(preview.counts.skip, 'row')} already imported.
            </Typography>
            {phase.status !== 'done' && (
              <Button
                variant="contained"
                onClick={handleImport}
                disabled={busy || toCreate.length === 0}
              >
                {busy ? 'Importing…' : `Import ${plural(toCreate.length, 'draft')}`}
              </Button>
            )}
          </Box>

          {phase.status === 'done' && (
            <Alert severity="success" sx={{ mb: 2 }}>
              Imported {plural(phase.result.created.length, 'draft')}
              {phase.result.skipped.length > 0 &&
                `; ${phase.result.skipped.length} were already there`}
              . Make the ready ones sellable from the inventory page.
            </Alert>
          )}
          {phase.status === 'done' && phase.result.invalid.length > 0 && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {plural(phase.result.invalid.length, 'row')} could not be imported:
              <List dense disablePadding>
                {phase.result.invalid.map((r) => (
                  <ListItem key={r.importKey} disableGutters>
                    <ListItemText primary={r.name} secondary={r.message} />
                  </ListItem>
                ))}
              </List>
            </Alert>
          )}
          {phase.status === 'error' && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {phase.message}
            </Alert>
          )}

          {preview.makersWithoutRecord.length > 0 && (
            <Alert severity="info" sx={{ mb: 2 }}>
              These makers have no artist record yet. Add them on the Artists page, then
              choose them on their drafts:
              <List dense disablePadding>
                {preview.makersWithoutRecord.map((m) => (
                  <ListItem key={m.name} disableGutters>
                    <ListItemText primary={`${m.name}: ${plural(m.rowCount, 'row')}`} />
                  </ListItem>
                ))}
              </List>
            </Alert>
          )}
          {preview.unknownCategories.length > 0 && (
            <Alert severity="info" sx={{ mb: 2 }}>
              No category matches {preview.unknownCategories.join(', ')}; those rows are
              imported uncategorized.
            </Alert>
          )}

          <TableContainer>
            <Table size="small" aria-label="Import preview">
              <TableHead>
                <TableRow>
                  <TableCell>Name</TableCell>
                  <TableCell>Maker</TableCell>
                  <TableCell align="right">Price</TableCell>
                  <TableCell align="right">Count</TableCell>
                  <TableCell>Outcome</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {preview.rows.map((r) => (
                  <TableRow key={r.row.importKey}>
                    <TableCell>{r.row.name}</TableCell>
                    <TableCell>{makerText(r)}</TableCell>
                    <TableCell align="right">
                      {r.row.priceCents === undefined ? '—' : formatPrice(r.row.priceCents)}
                    </TableCell>
                    <TableCell align="right">
                      {r.row.countRange ? `${r.row.count} (${r.row.countRange})` : r.row.count}
                    </TableCell>
                    <TableCell>
                      <OutcomeCell row={r} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </>
      )}
    </>
  );
}
