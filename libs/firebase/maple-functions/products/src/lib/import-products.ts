/**
 * Import Products (#382)
 *
 * Creates the drafts the import page previewed from the walkthrough CSV. The
 * page resolves each row against the artists and categories
 * (`buildImportPreview`); this route writes them, and only them:
 *
 * - every product is created as a draft, which stays out of Square until it
 *   is made sellable (#380), so an import can never reach the register;
 * - a row whose import key a product already carries is skipped, so
 *   importing the same file twice creates nothing new;
 * - each row is validated on its own, and a bad row is reported without
 *   stopping the rest.
 *
 * Admin and clerk, on the products router (Firestore only, no Square).
 */
import { throwInvalidArgument } from '@maple/firebase/functions';
import { ProductRepository } from '@maple/firebase/database';
import type { CreateProductInput } from '@maple/ts/domain';
import { productValidation } from '@maple/ts/validation';
import type {
  ImportProductsRequest,
  ImportProductsResponse,
} from '@maple/ts/firebase/api-types';

/** One file's worth, with room to spare: the walkthrough has 130 rows. */
export const MAX_IMPORT_ROWS = 500;

export async function importProducts(
  data: ImportProductsRequest,
): Promise<ImportProductsResponse> {
  const rows = data.products ?? [];
  if (rows.length === 0) throwInvalidArgument('Nothing to import.');
  if (rows.length > MAX_IMPORT_ROWS) {
    throwInvalidArgument(`At most ${MAX_IMPORT_ROWS} rows can be imported at once.`);
  }

  const existing = await ProductRepository.findAll();
  const taken = new Set(existing.map((p) => p.importKey).filter(Boolean) as string[]);

  const response: ImportProductsResponse = { created: [], skipped: [], invalid: [] };

  for (const row of rows) {
    if (!row.importKey?.trim()) {
      response.invalid.push({ importKey: '', name: row.name, message: 'Missing import key.' });
      continue;
    }
    if (taken.has(row.importKey)) {
      response.skipped.push(row.importKey);
      continue;
    }

    const input: CreateProductInput = {
      artistId: row.artistId ?? '',
      categoryId: row.categoryId || undefined,
      status: 'draft',
      name: row.name,
      priceCents: row.priceCents,
      quantity: row.quantity,
      countVerified: row.countVerified,
      listingMode: row.listingMode,
      etsyIntent: 'undecided',
      materials: row.materials,
      importKey: row.importKey,
      notes: row.notes,
    };

    const result = productValidation(input);
    if (result.hasErrors()) {
      response.invalid.push({
        importKey: row.importKey,
        name: row.name,
        message: Object.values(result.getErrors()).flat().join('; '),
      });
      continue;
    }

    const product = await ProductRepository.create(input, null);
    taken.add(row.importKey);
    response.created.push(product);
  }

  return response;
}
