'use client';

/**
 * RegisterStickerSheet (#381): printable stickers for register codes.
 *
 * Each sticker shows the code large (what is typed at the register), a short
 * name and the price. The sheet is laid out for 1" x 2-5/8" address labels,
 * 30 to a US letter page (Avery 5160 and its equivalents). On screen the
 * controls choose whose stickers and how many; printing hides everything but
 * the stickers.
 */
import { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  FormControl,
  GlobalStyles,
  InputLabel,
  MenuItem,
  Select,
  Skeleton,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import PrintIcon from '@mui/icons-material/Print';
import { fonts } from '@maple/react/theme';
import {
  formatPrice,
  isRegisterCode,
  isShopStock,
  normalizeRegisterCode,
  type Artist,
  type Product,
  type RequestState,
} from '@maple/ts/domain';

export interface Sticker {
  /** Unique per printed sticker. */
  key: string;
  code: string;
  name: string;
  priceCents: number;
}

export type StickerCopies = 'stock' | 'one';

/**
 * The stickers to print: one per coded variant of every product that is on
 * sale (services rung up at the register get none), repeated once per item in stock when `copies` is `stock`.
 */
export function buildStickers(
  products: Product[],
  options: { artistId?: string; copies: StickerCopies }
): Sticker[] {
  const out: Sticker[] = [];
  for (const product of products) {
    if (product.status !== 'active') continue;
    if (!isShopStock(product)) continue;
    if (options.artistId && product.artistId !== options.artistId) continue;
    const multi = product.variants.length > 1;
    for (const v of product.variants) {
      if (!isRegisterCode(v.sku)) continue;
      const code = normalizeRegisterCode(v.sku);
      const name = multi
        ? `${product.squareCache.name}, ${v.label}`
        : product.squareCache.name;
      const count = options.copies === 'stock' ? Math.max(v.quantity, 0) : 1;
      for (let i = 0; i < count; i++) {
        out.push({ key: `${v.id}-${i}`, code, name, priceCents: v.priceCents });
      }
    }
  }
  return out.sort((a, b) => a.code.localeCompare(b.code));
}

const LABEL_WIDTH = '2.625in';
const LABEL_HEIGHT = '1in';

function StickerLabel({ sticker }: { sticker: Sticker }) {
  return (
    <Box
      data-testid="register-sticker"
      sx={{
        width: LABEL_WIDTH,
        height: LABEL_HEIGHT,
        boxSizing: 'border-box',
        px: '0.12in',
        py: '0.06in',
        display: 'flex',
        alignItems: 'center',
        gap: '0.12in',
        overflow: 'hidden',
        outline: '1px dashed',
        outlineColor: 'divider',
        '@media print': { outline: 'none' },
      }}
    >
      <Typography
        component="span"
        sx={{
          fontFamily: fonts.mono,
          fontWeight: 700,
          fontSize: '26pt',
          lineHeight: 1,
          letterSpacing: '0.04em',
        }}
      >
        {sticker.code}
      </Typography>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography
          component="div"
          sx={{
            fontSize: '8pt',
            lineHeight: 1.15,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {sticker.name}
        </Typography>
        <Typography component="div" sx={{ fontSize: '11pt', fontWeight: 700 }}>
          {formatPrice(sticker.priceCents)}
        </Typography>
      </Box>
    </Box>
  );
}

export interface RegisterStickerSheetProps {
  productsState: RequestState<Product[]>;
  artists: Artist[];
}

export function RegisterStickerSheet({ productsState, artists }: RegisterStickerSheetProps) {
  const [artistId, setArtistId] = useState('');
  const [copies, setCopies] = useState<StickerCopies>('stock');

  const stickers = useMemo(
    () =>
      productsState.status === 'success'
        ? buildStickers(productsState.data, { artistId: artistId || undefined, copies })
        : [],
    [productsState, artistId, copies]
  );

  if (productsState.status === 'idle' || productsState.status === 'loading') {
    return (
      <Box aria-busy="true" aria-label="Loading stickers">
        <Skeleton variant="rectangular" height={56} sx={{ mb: 2 }} />
        <Skeleton variant="rectangular" height={200} />
      </Box>
    );
  }

  if (productsState.status === 'error') {
    return <Alert severity="error">Could not load the products for stickers.</Alert>;
  }

  return (
    <>
      <GlobalStyles
        styles={{
          '@page': { size: 'letter', margin: '0.5in 0.1875in' },
          '@media print': {
            'body *': { visibility: 'hidden' },
            '.register-sticker-sheet, .register-sticker-sheet *': {
              visibility: 'visible',
            },
            '.register-sticker-sheet': { position: 'absolute', left: 0, top: 0 },
          },
        }}
      />

      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 2,
          alignItems: 'center',
          mb: 3,
        }}
      >
        <FormControl size="small" sx={{ minWidth: 200 }}>
          <InputLabel id="sticker-artist-label" shrink>
            Artist
          </InputLabel>
          <Select
            labelId="sticker-artist-label"
            label="Artist"
            notched
            displayEmpty
            value={artistId}
            onChange={(e) => setArtistId(e.target.value)}
          >
            <MenuItem value="">Everyone</MenuItem>
            {artists.map((a) => (
              <MenuItem key={a.id} value={a.id}>
                {a.codeLetter ? `${a.name} (${a.codeLetter})` : a.name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        <ToggleButtonGroup
          size="small"
          exclusive
          value={copies}
          onChange={(_e, value: StickerCopies | null) => value && setCopies(value)}
          aria-label="How many stickers"
        >
          <ToggleButton value="stock">One per item in stock</ToggleButton>
          <ToggleButton value="one">One per code</ToggleButton>
        </ToggleButtonGroup>

        <Typography color="textSecondary" sx={{ flex: 1 }}>
          {stickers.length === 1 ? '1 sticker' : `${stickers.length} stickers`}
          {stickers.length > 0 && `, ${Math.ceil(stickers.length / 30)} sheet${stickers.length > 30 ? 's' : ''} of 30`}
        </Typography>

        <Button
          variant="contained"
          startIcon={<PrintIcon />}
          onClick={() => window.print()}
          disabled={stickers.length === 0}
        >
          Print
        </Button>
      </Box>

      {stickers.length === 0 ? (
        <Alert severity="info">
          No stickers to print. Products get register codes when they are made sellable, or
          from Assign register codes on the inventory page, once their artist has a register
          letter.
        </Alert>
      ) : (
        <Box
          className="register-sticker-sheet"
          sx={{
            display: 'grid',
            gridTemplateColumns: `repeat(3, ${LABEL_WIDTH})`,
            gridAutoRows: LABEL_HEIGHT,
            columnGap: '0.125in',
            bgcolor: 'background.paper',
            width: 'max-content',
          }}
        >
          {stickers.map((s) => (
            <StickerLabel key={s.key} sticker={s} />
          ))}
        </Box>
      )}
    </>
  );
}
