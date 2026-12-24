'use client';

/**
 * SplitProductDialog (#382): takes pieces off a draft into more specific
 * drafts, e.g. "labradorite rings, 9" into a draft per stone, or a
 * one-of-a-kind piece that wants its own Etsy listing.
 *
 * What the parts take, the original loses; taking all of it removes the
 * original. Each part keeps the original's artist, category, notes and count
 * status, and its price unless one is typed. Nothing reaches Square.
 */
import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import {
  errorMessageFor,
  formatPrice,
  getTotalQuantity,
  planSplit,
  type Product,
  type SplitPart,
} from '@maple/ts/domain';
import type { SplitProductResponse } from '@maple/ts/firebase/api-types';

interface PartDraft {
  key: number;
  name: string;
  quantity: string;
  price: string;
  material: string;
}

function blankPart(key: number): PartDraft {
  return { key, name: '', quantity: '1', price: '', material: '' };
}

/** The typed rows as the split route takes them. */
export function toSplitParts(drafts: PartDraft[]): SplitPart[] {
  return drafts.map((d) => {
    const price = d.price.trim();
    const material = d.material.trim();
    return {
      name: d.name.trim(),
      quantity: Number(d.quantity),
      priceCents: price === '' ? undefined : Math.round(Number(price) * 100),
      materials: material ? [material] : undefined,
    };
  });
}

export interface SplitProductDialogProps {
  /** The draft to split; the dialog is open while one is given. */
  product: Product | null;
  onClose: () => void;
  onSplit: (id: string, parts: SplitPart[]) => Promise<SplitProductResponse>;
}

export function SplitProductDialog({ product, onClose, onSplit }: SplitProductDialogProps) {
  const [parts, setParts] = useState<PartDraft[]>([blankPart(0)]);
  const [nextKey, setNextKey] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A fresh form for each product opened; keyed on the id so a reload of the
  // same product while the dialog is open keeps what was typed.
  const productId = product?.id;
  useEffect(() => {
    if (productId) {
      setParts([blankPart(0)]);
      setNextKey(1);
      setError(null);
    }
  }, [productId]);

  if (!product) return null;

  const total = getTotalQuantity(product);
  const price = product.variants[0]?.priceCents ?? 0;
  const splitParts = toSplitParts(parts);
  const plan = planSplit(product, splitParts);

  const update = (key: number, change: Partial<PartDraft>) =>
    setParts((prev) => prev.map((p) => (p.key === key ? { ...p, ...change } : p)));

  const handleSplit = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSplit(product.id, splitParts);
      onClose();
    } catch (e) {
      setError(errorMessageFor(e, 'Could not split the product'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={saving ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle>Split {product.squareCache.name}</DialogTitle>
      <DialogContent>
        <Typography color="textSecondary" sx={{ mb: 2 }}>
          {total} in stock at {formatPrice(price)}. Each part becomes
          its own draft with the same artist, category and notes. Leave the price blank to
          keep {formatPrice(price)}.
        </Typography>

        {parts.map((part, i) => (
          <Box
            key={part.key}
            sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', mb: 1.5 }}
          >
            <TextField
              label={`Part ${i + 1} name`}
              size="small"
              value={part.name}
              onChange={(e) => update(part.key, { name: e.target.value })}
              sx={{ flex: 2 }}
            />
            <TextField
              label="Quantity"
              size="small"
              type="number"
              value={part.quantity}
              onChange={(e) => update(part.key, { quantity: e.target.value })}
              slotProps={{ htmlInput: { min: 1, step: 1 } }}
              sx={{ width: 100 }}
            />
            <TextField
              label="Price"
              size="small"
              type="number"
              value={part.price}
              onChange={(e) => update(part.key, { price: e.target.value })}
              slotProps={{
                input: { startAdornment: <InputAdornment position="start">$</InputAdornment> },
                htmlInput: { min: 0, step: 0.01 },
              }}
              sx={{ width: 130 }}
            />
            <TextField
              label="Material"
              size="small"
              value={part.material}
              onChange={(e) => update(part.key, { material: e.target.value })}
              sx={{ flex: 1 }}
            />
            <IconButton
              aria-label={`Remove part ${i + 1}`}
              onClick={() => setParts((prev) => prev.filter((p) => p.key !== part.key))}
              disabled={parts.length === 1}
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </Box>
        ))}

        <Button
          startIcon={<AddIcon />}
          onClick={() => {
            setParts((prev) => [...prev, blankPart(nextKey)]);
            setNextKey((k) => k + 1);
          }}
        >
          Add part
        </Button>

        {plan.problems.length === 0 ? (
          <Typography sx={{ mt: 2 }}>
            {plan.remaining === 0
              ? `The parts take all ${total}, so ${product.squareCache.name} will be removed.`
              : `${plan.remaining} will stay on ${product.squareCache.name}.`}
          </Typography>
        ) : (
          <Alert severity="warning" sx={{ mt: 2 }}>
            {plan.problems.map((p) => (
              <div key={p}>{p}</div>
            ))}
          </Alert>
        )}

        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button
          variant="contained"
          onClick={handleSplit}
          disabled={saving || plan.problems.length > 0}
        >
          {saving ? 'Splitting…' : 'Split'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
