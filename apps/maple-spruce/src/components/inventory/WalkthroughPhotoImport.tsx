'use client';

/**
 * Gives products their identification photos from a walkthrough's crops.
 *
 * Pick the crop files (`<folder>__<item_id>.jpg`); each is matched to the
 * products imported from that walkthrough row, shown for a look, then
 * uploaded one by one. Products that already have an identification photo
 * are left alone unless "Replace" is ticked.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  LinearProgress,
  Skeleton,
  Typography,
} from '@mui/material';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import { httpsCallableFromURL } from 'firebase/functions';
import {
  getMapleFunctions,
  routerCallableUrl,
} from '@maple/ts/firebase/firebase-config';
import { useRefreshProducts } from '@maple/react/data/refresh-products';
import {
  errorMessageFor,
  matchWalkthroughPhotos,
  type Product,
  type RequestState,
} from '@maple/ts/domain';
import type {
  UploadProductPhotoRequest,
  UploadProductPhotoResponse,
} from '@maple/ts/firebase/api-types';

export interface WalkthroughPhotoImportProps {
  productsState: RequestState<Product[]>;
  /** Stores one crop as a product's identification photo. Overridable for stories. */
  uploadPhoto?: (productId: string, file: File) => Promise<void>;
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function callUpload(productId: string, file: File): Promise<void> {
  const upload = httpsCallableFromURL<UploadProductPhotoRequest, UploadProductPhotoResponse>(
    getMapleFunctions(),
    routerCallableUrl('productCatalog', 'uploadProductPhoto'),
  );
  await upload({
    productId,
    kind: 'identification',
    imageBase64: await readAsBase64(file),
    contentType: file.type || 'image/jpeg',
    source: 'walkthrough',
  });
}

type Run =
  | { status: 'idle' }
  | { status: 'running'; done: number; total: number }
  | { status: 'finished'; done: number; failures: { name: string; error: string }[] };

export function WalkthroughPhotoImport({
  productsState,
  uploadPhoto = callUpload,
}: WalkthroughPhotoImportProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [replace, setReplace] = useState(false);
  const [run, setRun] = useState<Run>({ status: 'idle' });
  const input = useRef<HTMLInputElement>(null);
  const refreshProducts = useRefreshProducts();

  const previews = useMemo(
    () => new Map(files.map((f) => [f.name, URL.createObjectURL(f)])),
    [files],
  );
  useEffect(() => () => previews.forEach((url) => URL.revokeObjectURL(url)), [previews]);

  const { matches, unmatched } = useMemo(
    () =>
      productsState.status === 'success'
        ? matchWalkthroughPhotos(
            files.map((f) => f.name),
            productsState.data,
          )
        : { matches: [], unmatched: [] },
    [files, productsState],
  );
  const toUpload = matches.filter((m) => replace || !m.hasPhoto);
  const withPhoto = matches.filter((m) => m.hasPhoto).length;

  if (productsState.status === 'idle' || productsState.status === 'loading') {
    return (
      <Box aria-busy="true" aria-label="Loading products">
        <Skeleton variant="rectangular" height={56} sx={{ mb: 2 }} />
        <Skeleton variant="rectangular" height={200} />
      </Box>
    );
  }
  if (productsState.status === 'error') {
    return <Alert severity="error">Could not load the products to match photos to.</Alert>;
  }

  const handleUpload = async () => {
    const byName = new Map(files.map((f) => [f.name, f]));
    const failures: { name: string; error: string }[] = [];
    setRun({ status: 'running', done: 0, total: toUpload.length });
    let done = 0;
    for (const m of toUpload) {
      try {
        await uploadPhoto(m.product.id, byName.get(m.fileName) as File);
        done += 1;
      } catch (err) {
        failures.push({
          name: m.product.squareCache.name,
          error: errorMessageFor(err, 'Upload failed'),
        });
      }
      setRun({ status: 'running', done: done + failures.length, total: toUpload.length });
    }
    setRun({ status: 'finished', done, failures });
    if (done > 0) void refreshProducts();
  };

  const running = run.status === 'running';

  return (
    <Box>
      <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
        Crops are named <code>&lt;folder&gt;__&lt;item&gt;.jpg</code>, after the walkthrough
        row each product was imported from. They become identification photos: shown in
        the portal and, once a product is in Square, at the register. Not used on Etsy.
      </Typography>

      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png"
        multiple
        hidden
        aria-label="Choose crop files"
        onChange={(e) => {
          setFiles(Array.from(e.target.files ?? []));
          setRun({ status: 'idle' });
        }}
      />
      <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap', mb: 2 }}>
        <Button
          variant="outlined"
          startIcon={<FolderOpenIcon />}
          disabled={running}
          onClick={() => input.current?.click()}
        >
          Choose crop files
        </Button>
        {files.length > 0 && (
          <Typography variant="body2" aria-live="polite">
            {matches.length} {matches.length === 1 ? 'product' : 'products'} matched from{' '}
            {files.length} {files.length === 1 ? 'file' : 'files'}
            {withPhoto > 0 && `, ${withPhoto} already with a photo`}
          </Typography>
        )}
      </Box>

      {withPhoto > 0 && (
        <FormControlLabel
          control={
            <Checkbox
              checked={replace}
              disabled={running}
              onChange={(e) => setReplace(e.target.checked)}
            />
          }
          label="Replace photos products already have"
        />
      )}

      {unmatched.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          No product for: {unmatched.join(', ')}
        </Alert>
      )}

      {matches.length > 0 && (
        <Box
          role="list"
          aria-label="Matched photos"
          sx={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
            gap: 1.5,
            mb: 2,
          }}
        >
          {matches.map((m) => (
            <Box
              key={`${m.fileName}:${m.product.id}`}
              role="listitem"
              sx={{ opacity: replace || !m.hasPhoto ? 1 : 0.45 }}
            >
              <Box
                component="img"
                src={previews.get(m.fileName)}
                alt={m.product.squareCache.name}
                sx={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: 1 }}
              />
              <Typography variant="body2" sx={{ lineHeight: 1.25 }}>
                {m.product.squareCache.name}
              </Typography>
              {m.hasPhoto && <Chip size="small" label="Has a photo" sx={{ mt: 0.5 }} />}
            </Box>
          ))}
        </Box>
      )}

      {run.status === 'running' && (
        <Box sx={{ mb: 2 }}>
          <LinearProgress
            variant="determinate"
            value={(run.done / Math.max(run.total, 1)) * 100}
            aria-label="Upload progress"
          />
          <Typography variant="body2" sx={{ mt: 0.5 }}>
            {run.done} of {run.total}
          </Typography>
        </Box>
      )}
      {run.status === 'finished' && (
        <Alert severity={run.failures.length > 0 ? 'warning' : 'success'} sx={{ mb: 2 }}>
          {run.done} {run.done === 1 ? 'photo' : 'photos'} added.
          {run.failures.length > 0 &&
            ` ${run.failures.length} failed: ${run.failures.map((f) => `${f.name} (${f.error})`).join('; ')}`}
        </Alert>
      )}

      {matches.length > 0 && (
        <Button
          variant="contained"
          startIcon={<CloudUploadIcon />}
          disabled={running || toUpload.length === 0}
          onClick={handleUpload}
        >
          {running
            ? 'Uploading…'
            : `Upload ${toUpload.length} ${toUpload.length === 1 ? 'photo' : 'photos'}`}
        </Button>
      )}
    </Box>
  );
}
