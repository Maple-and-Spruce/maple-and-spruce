'use client';

/**
 * Register code stickers (#381): print the codes Katie and Nathan type at the
 * register, to stick on the items.
 */
import Link from 'next/link';
import { Box, Button, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { RegisterStickerSheet } from '../../../../components/inventory';
import { useArtists, useProducts } from '../../../../hooks';

export default function RegisterStickersPage() {
  const { productsState } = useProducts();
  const { artistsState } = useArtists();

  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 3 }}>
        <Button component={Link} href="/inventory" startIcon={<ArrowBackIcon />}>
          Inventory
        </Button>
        <Typography variant="h4" component="h1">
          Register stickers
        </Typography>
      </Box>
      <RegisterStickerSheet
        productsState={productsState}
        artists={artistsState.status === 'success' ? artistsState.data : []}
      />
    </>
  );
}
