'use client';

import { useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Divider,
  IconButton,
  Stack,
  Typography,
} from '@mui/material';
import AddPhotoAlternateIcon from '@mui/icons-material/AddPhotoAlternate';
import DeleteIcon from '@mui/icons-material/Delete';
import { httpsCallableFromURL } from 'firebase/functions';
import {
  getMapleFunctions,
  routerCallableUrl,
} from '@maple/ts/firebase/firebase-config';
import {
  errorMessageFor,
  MAX_LISTING_PHOTOS,
  type Product,
  type ProductPhoto,
} from '@maple/ts/domain';
import type {
  RemoveProductPhotoRequest,
  RemoveProductPhotoResponse,
  UploadProductPhotoRequest,
  UploadProductPhotoResponse,
} from '@maple/ts/firebase/api-types';
import { useRefreshProducts } from '@maple/react/data/refresh-products';
import { prepareImageForUpload } from '@maple/react/ui';

export interface ListingPhotosProps {
  product: Product;
  /** Stores a listing photo and returns the product's photos after it. Overridable for stories. */
  uploadPhoto?: (productId: string, file: File) => Promise<ProductPhoto[]>;
  /** Removes one and returns the photos left. Overridable for stories. */
  removePhoto?: (productId: string, storagePath: string) => Promise<ProductPhoto[]>;
  /** Validate and shrink a picked file. Overridable for stories. */
  prepareFile?: typeof prepareImageForUpload;
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function callUpload(productId: string, file: File): Promise<ProductPhoto[]> {
  const upload = httpsCallableFromURL<UploadProductPhotoRequest, UploadProductPhotoResponse>(
    getMapleFunctions(),
    routerCallableUrl('productCatalog', 'uploadProductPhoto'),
  );
  const result = await upload({
    productId,
    kind: 'listing',
    imageBase64: await readAsBase64(file),
    contentType: file.type,
  });
  return result.data.product.listingPhotos ?? [];
}

async function callRemove(productId: string, storagePath: string): Promise<ProductPhoto[]> {
  const remove = httpsCallableFromURL<RemoveProductPhotoRequest, RemoveProductPhotoResponse>(
    getMapleFunctions(),
    routerCallableUrl('productCatalog', 'removeProductPhoto'),
  );
  const result = await remove({ productId, storagePath });
  return result.data.product.listingPhotos ?? [];
}

type Busy = { status: 'idle' } | { status: 'adding' } | { status: 'removing'; storagePath: string };

/**
 * The photos taken to sell a piece, for Etsy (and later the website). They
 * never go to Square: the register shows the identification photo instead.
 * Each change is saved as it is made, so it needs a saved product.
 */
export function ListingPhotos({
  product,
  uploadPhoto = callUpload,
  removePhoto = callRemove,
  prepareFile = prepareImageForUpload,
}: ListingPhotosProps) {
  const [photos, setPhotos] = useState<ProductPhoto[]>(product.listingPhotos ?? []);
  const [busy, setBusy] = useState<Busy>({ status: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const refreshProducts = useRefreshProducts();

  const full = photos.length >= MAX_LISTING_PHOTOS;

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setBusy({ status: 'adding' });
    try {
      const room = MAX_LISTING_PHOTOS - photos.length;
      for (const picked of Array.from(files).slice(0, room)) {
        const prepared = await prepareFile(picked);
        if (!prepared.ok) {
          setError(prepared.error);
          continue;
        }
        setPhotos(await uploadPhoto(product.id, prepared.file));
      }
    } catch (err) {
      setError(errorMessageFor(err, 'The photo could not be added.'));
    } finally {
      // Some of the photos may have been saved before one failed.
      void refreshProducts();
      setBusy({ status: 'idle' });
      if (input.current) input.current.value = '';
    }
  };

  const handleRemove = async (storagePath: string) => {
    setError(null);
    setBusy({ status: 'removing', storagePath });
    try {
      setPhotos(await removePhoto(product.id, storagePath));
      void refreshProducts();
    } catch (err) {
      setError(errorMessageFor(err, 'The photo could not be removed.'));
    } finally {
      setBusy({ status: 'idle' });
    }
  };

  return (
    <Box>
      <Divider textAlign="left">
        <Typography variant="overline" color="textSecondary">
          Listing photos
        </Typography>
      </Divider>
      <Typography variant="caption" color="textSecondary" component="p" sx={{ mb: 1 }}>
        Good photos to sell from, used on Etsy in this order. Not shown in Square.
      </Typography>

      {photos.length === 0 ? (
        <Typography variant="body2" color="textSecondary" sx={{ mb: 1 }}>
          No listing photos yet.
        </Typography>
      ) : (
        <Stack
          direction="row"
          useFlexGap
          sx={{ flexWrap: 'wrap', gap: 1, mb: 1 }}
          aria-label="Listing photos"
          role="list"
        >
          {photos.map((photo, index) => (
            <Box
              key={photo.storagePath}
              role="listitem"
              sx={{ position: 'relative', width: 96, height: 96 }}
            >
              <Box
                component="img"
                src={photo.url}
                alt={`Listing photo ${index + 1}`}
                sx={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 1 }}
              />
              <IconButton
                size="small"
                aria-label={`Remove listing photo ${index + 1}`}
                disabled={busy.status !== 'idle'}
                onClick={() => handleRemove(photo.storagePath)}
                sx={{
                  position: 'absolute',
                  top: 2,
                  right: 2,
                  bgcolor: 'background.paper',
                  '&:hover': { bgcolor: 'background.paper' },
                }}
              >
                {busy.status === 'removing' && busy.storagePath === photo.storagePath ? (
                  <CircularProgress size={16} />
                ) : (
                  <DeleteIcon fontSize="small" />
                )}
              </IconButton>
            </Box>
          ))}
        </Stack>
      )}

      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/gif,image/heic,image/heif"
        multiple
        hidden
        aria-label="Choose listing photos"
        onChange={(e) => handleFiles(e.target.files)}
      />
      <Button
        size="small"
        variant="outlined"
        startIcon={
          busy.status === 'adding' ? <CircularProgress size={16} /> : <AddPhotoAlternateIcon />
        }
        disabled={busy.status !== 'idle' || full}
        onClick={() => input.current?.click()}
      >
        {busy.status === 'adding' ? 'Adding…' : 'Add listing photos'}
      </Button>
      {full && (
        <Typography variant="caption" color="textSecondary" sx={{ ml: 1 }}>
          {MAX_LISTING_PHOTOS} is the most Etsy takes.
        </Typography>
      )}
      {error && (
        <Alert severity="error" sx={{ mt: 1 }}>
          {error}
        </Alert>
      )}
    </Box>
  );
}
