'use client';

/**
 * RegisterCodeChecklist (#381): the list to work from while writing register
 * codes on dot stickers.
 *
 * One row per coded variant of every product on sale: the code to write, what
 * it goes on, the artist, the price to check against the shelf, and how many
 * dots to write (one per piece in stock). The empty box is ticked by hand once
 * the dots are on. Printing hides everything but the list.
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
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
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
  identifyingImageUrl,
  type RequestState,
} from '@maple/ts/domain';

export interface CodeChecklistRow {
  /** The variant id. */
  key: string;
  code: string;
  name: string;
  artistId: string;
  priceCents: number;
  /** Dots to write: one per piece in stock. */
  dots: number;
  /** A picture to tell which piece the dots go on. */
  imageUrl?: string;
}

/**
 * The checklist rows: one per coded variant of every product on sale
 * (services rung up at the register have nothing to stick a dot on), in code
 * order, which groups each artist's pieces together under their letter.
 */
export function buildCodeChecklist(
  products: Product[],
  options: { artistId?: string } = {}
): CodeChecklistRow[] {
  const out: CodeChecklistRow[] = [];
  for (const product of products) {
    if (product.status !== 'active') continue;
    if (!isShopStock(product)) continue;
    if (options.artistId && product.artistId !== options.artistId) continue;
    const multi = product.variants.length > 1;
    for (const v of product.variants) {
      if (!isRegisterCode(v.sku)) continue;
      out.push({
        key: v.id,
        code: normalizeRegisterCode(v.sku),
        name: multi ? `${product.squareCache.name}, ${v.label}` : product.squareCache.name,
        artistId: product.artistId,
        priceCents: v.priceCents,
        dots: Math.max(v.quantity, 0),
        imageUrl: identifyingImageUrl(product),
      });
    }
  }
  return out.sort((a, b) => a.code.localeCompare(b.code));
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** An empty box to tick with a pen. */
function TickBox() {
  return (
    <Box
      aria-hidden
      sx={{
        width: 14,
        height: 14,
        border: '1.5px solid',
        borderColor: 'text.primary',
        borderRadius: '2px',
      }}
    />
  );
}

export interface RegisterCodeChecklistProps {
  productsState: RequestState<Product[]>;
  artists: Artist[];
}

export function RegisterCodeChecklist({ productsState, artists }: RegisterCodeChecklistProps) {
  const [artistId, setArtistId] = useState('');

  const rows = useMemo(
    () =>
      productsState.status === 'success'
        ? buildCodeChecklist(productsState.data, { artistId: artistId || undefined })
        : [],
    [productsState, artistId]
  );
  const artistName = useMemo(() => new Map(artists.map((a) => [a.id, a.name])), [artists]);

  if (productsState.status === 'idle' || productsState.status === 'loading') {
    return (
      <Box aria-busy="true" aria-label="Loading register codes">
        <Skeleton variant="rectangular" height={56} sx={{ mb: 2 }} />
        <Skeleton variant="rectangular" height={200} />
      </Box>
    );
  }

  if (productsState.status === 'error') {
    return <Alert severity="error">Could not load the products for the code checklist.</Alert>;
  }

  const dots = rows.reduce((sum, r) => sum + r.dots, 0);

  return (
    <>
      <GlobalStyles
        styles={{
          '@page': { size: 'letter', margin: '0.5in' },
          '@media print': {
            'body *': { visibility: 'hidden' },
            '.register-code-checklist, .register-code-checklist *': {
              visibility: 'visible',
            },
            '.register-code-checklist': { position: 'absolute', left: 0, top: 0, width: '100%' },
          },
        }}
      />

      <Typography color="textSecondary" sx={{ mb: 2 }}>
        Write each code on a dot sticker for every piece in stock, then tick the box.
      </Typography>

      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center', mb: 3 }}>
        <FormControl size="small" sx={{ minWidth: 200 }}>
          <InputLabel id="checklist-artist-label" shrink>
            Artist
          </InputLabel>
          <Select
            labelId="checklist-artist-label"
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

        <Typography color="textSecondary" sx={{ flex: 1 }}>
          {plural(rows.length, 'code')}
          {rows.length > 0 && `, ${plural(dots, 'dot')} to write`}
        </Typography>

        <Button
          variant="contained"
          startIcon={<PrintIcon />}
          onClick={() => window.print()}
          disabled={rows.length === 0}
        >
          Print
        </Button>
      </Box>

      {rows.length === 0 ? (
        <Alert severity="info">
          No register codes yet. Products get codes when they are made sellable, or from
          Assign register codes on the inventory page, once their artist has a register
          letter.
        </Alert>
      ) : (
        <TableContainer className="register-code-checklist">
          <Table size="small" aria-label="Register code checklist">
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox">
                  <Box component="span" sx={visuallyHidden}>
                    Done
                  </Box>
                </TableCell>
                <TableCell>Code</TableCell>
                <TableCell>Item</TableCell>
                <TableCell>Artist</TableCell>
                <TableCell align="right">Price</TableCell>
                <TableCell align="right">Dots</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.key} sx={{ breakInside: 'avoid' }}>
                  <TableCell padding="checkbox">
                    <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                      <TickBox />
                    </Box>
                  </TableCell>
                  <TableCell
                    sx={{
                      fontFamily: fonts.mono,
                      fontWeight: 700,
                      fontSize: '1.1rem',
                      letterSpacing: '0.04em',
                    }}
                  >
                    {r.code}
                  </TableCell>
                  <TableCell>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      {r.imageUrl ? (
                        <Box
                          component="img"
                          src={r.imageUrl}
                          alt=""
                          sx={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 0.5, flexShrink: 0 }}
                        />
                      ) : null}
                      {r.name}
                    </Box>
                  </TableCell>
                  <TableCell>{artistName.get(r.artistId) ?? ''}</TableCell>
                  <TableCell align="right">{formatPrice(r.priceCents)}</TableCell>
                  <TableCell align="right">{r.dots}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </>
  );
}

const visuallyHidden = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
} as const;
