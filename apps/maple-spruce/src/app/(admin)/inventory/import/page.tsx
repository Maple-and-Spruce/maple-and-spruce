'use client';

/**
 * Inventory import (#382): bring the walkthrough CSV in as drafts, with a
 * preview of what each row becomes before anything is written.
 */
import Link from 'next/link';
import { Box, Button, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { InventoryImport } from '../../../../components/inventory';
import { useArtists, useCategories, useProducts } from '../../../../hooks';

export default function InventoryImportPage() {
  const { productsState, importProducts } = useProducts();
  const { artistsState } = useArtists();
  const { categoriesState } = useCategories();

  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 3 }}>
        <Button component={Link} href="/inventory" startIcon={<ArrowBackIcon />}>
          Inventory
        </Button>
        <Typography variant="h4" component="h1">
          Import inventory
        </Typography>
      </Box>
      <InventoryImport
        productsState={productsState}
        artistsState={artistsState}
        categoriesState={categoriesState}
        onImport={importProducts}
      />
    </>
  );
}
