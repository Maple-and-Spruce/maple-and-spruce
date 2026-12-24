'use client';

/**
 * Walkthrough photos: identification crops from a shop walkthrough, matched to
 * the products imported from it and uploaded in one go.
 */
import Link from 'next/link';
import { Box, Button, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { WalkthroughPhotoImport } from '../../../../components/inventory';
import { useProducts } from '../../../../hooks';

export default function WalkthroughPhotosPage() {
  const { productsState } = useProducts();

  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 3 }}>
        <Button component={Link} href="/inventory" startIcon={<ArrowBackIcon />}>
          Inventory
        </Button>
        <Typography variant="h4" component="h1">
          Walkthrough photos
        </Typography>
      </Box>
      <WalkthroughPhotoImport productsState={productsState} />
    </>
  );
}
