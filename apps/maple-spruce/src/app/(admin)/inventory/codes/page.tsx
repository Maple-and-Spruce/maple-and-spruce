'use client';

/**
 * Register code checklist (#381): the codes Katie and Nathan write on dot
 * stickers and type at the register.
 */
import Link from 'next/link';
import { Box, Button, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { RegisterCodeChecklist } from '../../../../components/inventory';
import { useArtists, useProducts } from '../../../../hooks';

export default function RegisterCodeChecklistPage() {
  const { productsState } = useProducts();
  const { artistsState } = useArtists();

  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 3 }}>
        <Button component={Link} href="/inventory" startIcon={<ArrowBackIcon />}>
          Inventory
        </Button>
        <Typography variant="h4" component="h1">
          Register code checklist
        </Typography>
      </Box>
      <RegisterCodeChecklist
        productsState={productsState}
        artists={artistsState.status === 'success' ? artistsState.data : []}
      />
    </>
  );
}
