/**
 * Importing the shop walkthrough CSV (#382).
 *
 * The walkthrough produced one row per item type (one stone of ring, one
 * shelf of scarves) with a name, price, count or count range, a maker that
 * may be a guess ("Elle?"), and photo references. This module turns that
 * file into a preview: what each row becomes, and why a row is not yet
 * ready to sell. Everything is imported as a draft; nothing reaches Square
 * until the drafts are made sellable.
 *
 * Pure functions, shared by the import page and the server route, so the
 * preview and what gets written cannot disagree.
 */
import type { Artist } from './artist';
import type { ListingMode } from './product';

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/**
 * Parses CSV text (RFC 4180: quoted fields, doubled quotes, newlines inside
 * quotes, CRLF or LF) into records keyed by the header row. Blank lines are
 * skipped. Header names are trimmed and lower-cased.
 */
export function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const nonBlank = rows.filter((r) => r.some((f) => f.trim() !== ''));
  if (nonBlank.length === 0) return [];
  const header = nonBlank[0].map((h) => h.trim().toLowerCase());
  return nonBlank.slice(1).map((r) => {
    const record: Record<string, string> = {};
    header.forEach((h, i) => {
      record[h] = (r[i] ?? '').trim();
    });
    return record;
  });
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

/** The columns the walkthrough file must have. */
export const REQUIRED_IMPORT_COLUMNS = ['item_id', 'name', 'price', 'count', 'maker'] as const;

export type CountConfidence = 'high' | 'med' | 'low' | 'ask';

/** One row of the walkthrough file, read but not yet matched to records. */
export interface InventoryImportRow {
  /** `<folder>/<item_id>`, or the item id alone when there is no folder. */
  importKey: string;
  name: string;
  category: string;
  /** The stone or material, when the row names one. */
  material: string;
  /** Undefined when the row has no readable price. */
  priceCents?: number;
  count: number;
  /** The range the count was estimated from, e.g. "8-12". */
  countRange: string;
  countConfidence: CountConfidence;
  /** The maker as written, e.g. "Elle?". */
  maker: string;
  /** Internal notes: where it sits, photos, how the price was read. */
  notes: string;
}

export interface ParsedImport {
  rows: InventoryImportRow[];
  /** Problems that stop a row (or the whole file) from being read. */
  errors: string[];
}

function parsePriceCents(raw: string): number | undefined {
  const cleaned = raw.replace(/[$,\s]/g, '');
  if (cleaned === '') return undefined;
  const dollars = Number(cleaned);
  if (!Number.isFinite(dollars) || dollars <= 0) return undefined;
  return Math.round(dollars * 100);
}

function parseConfidence(raw: string): CountConfidence {
  const v = raw.trim().toLowerCase();
  if (v === 'high' || v === 'med' || v === 'low' || v === 'ask') return v;
  return v === '' ? 'high' : 'ask';
}

function joinNotes(parts: Array<[string, string | undefined]>): string {
  return parts
    .filter(([, v]) => v !== undefined && v.trim() !== '')
    .map(([label, v]) => `${label}: ${(v as string).trim()}`)
    .join('\n');
}

/** Reads the walkthrough CSV. Rows without an id or name are reported, not guessed. */
export function parseInventoryCsv(text: string): ParsedImport {
  const records = parseCsv(text);
  const errors: string[] = [];
  if (records.length === 0) {
    return { rows: [], errors: ['The file has no rows.'] };
  }
  const missing = REQUIRED_IMPORT_COLUMNS.filter((c) => !(c in records[0]));
  if (missing.length > 0) {
    return { rows: [], errors: [`The file is missing the column(s): ${missing.join(', ')}.`] };
  }

  const rows: InventoryImportRow[] = [];
  const seen = new Set<string>();
  records.forEach((r, i) => {
    const line = i + 2; // header is line 1
    const itemId = r['item_id'] ?? '';
    const name = r['name'] ?? '';
    if (!itemId || !name) {
      errors.push(`Line ${line}: needs both an item_id and a name.`);
      return;
    }
    const importKey = r['folder'] ? `${r['folder']}/${itemId}` : itemId;
    if (seen.has(importKey)) {
      errors.push(`Line ${line}: ${importKey} appears twice in the file.`);
      return;
    }
    seen.add(importKey);

    const count = Number.parseInt(r['count'] ?? '', 10);
    rows.push({
      importKey,
      name,
      category: r['category'] ?? '',
      material: r['stone_material'] ?? '',
      priceCents: parsePriceCents(r['price'] ?? ''),
      count: Number.isFinite(count) && count > 0 ? count : 0,
      countRange: r['count_range'] ?? '',
      countConfidence: parseConfidence(r['count_confidence'] ?? ''),
      maker: r['maker'] ?? '',
      notes: joinNotes([
        ['Where', [r['zone'], r['display']].filter(Boolean).join(', ')],
        ['Photos', r['photos']],
        ['Price', r['price_source']],
        ['Count', r['count_range'] ? `${r['count']} (range ${r['count_range']})` : undefined],
        ['Notes', r['notes']],
      ]),
    });
  });

  return { rows, errors };
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

export type MakerMatch =
  | { kind: 'matched'; artist: ImportArtist; certain: boolean }
  | { kind: 'unknown' }
  | { kind: 'noRecord'; name: string; certain: boolean };

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Matches a maker as written ("Elle", "Crystal Miller?") to an artist record:
 * the full name, or a name the record starts with (a first name). A trailing
 * "?" means the maker was a guess, so the row needs a check. "?" or blank is
 * an unknown maker.
 */
export function matchMaker(
  raw: string,
  artists: Array<ImportArtist>
): MakerMatch {
  const trimmed = raw.trim();
  const certain = !trimmed.endsWith('?');
  const name = trimmed.replace(/\?+$/, '').trim();
  if (name === '') return { kind: 'unknown' };

  const wanted = norm(name);
  const exact = artists.find((a) => norm(a.name) === wanted);
  if (exact) return { kind: 'matched', artist: exact, certain };

  const byFirst = artists.filter((a) => norm(a.name).startsWith(`${wanted} `));
  if (byFirst.length === 1) return { kind: 'matched', artist: byFirst[0], certain };

  return { kind: 'noRecord', name, certain };
}

/** The category record with this name, ignoring case. */
export function matchCategory<C extends { id: string; name: string }>(
  raw: string,
  categories: C[]
): C | undefined {
  const wanted = norm(raw);
  if (!wanted) return undefined;
  return categories.find((c) => norm(c.name) === wanted);
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

/** The artist fields the import reads. */
export type ImportArtist = Pick<Artist, 'id' | 'name' | 'defaultCommissionRate'>;

export type ImportDraftReason =
  | 'noPrice'
  | 'unknownMaker'
  | 'makerNoRecord'
  | 'makerUnconfirmed'
  | 'makerNoSplit'
  | 'estimatedCount'
  | 'noCount';

export const IMPORT_DRAFT_REASON_LABELS: Record<ImportDraftReason, string> = {
  noPrice: 'No price',
  unknownMaker: 'Maker unknown',
  makerNoRecord: 'Maker has no artist record',
  makerUnconfirmed: 'Maker is a guess',
  makerNoSplit: "Artist's split not set yet",
  estimatedCount: 'Count is an estimate',
  noCount: 'No count',
};

/** What a row becomes. */
export type ImportOutcome =
  /** Already imported: skipped. */
  | { kind: 'skip' }
  /** Imported as a draft that can be made sellable straight away. */
  | { kind: 'ready' }
  /** Imported as a draft that needs these things first. */
  | { kind: 'draft'; reasons: ImportDraftReason[] };

/** One row resolved against the portal's artists and categories. */
export interface ImportPreviewRow {
  row: InventoryImportRow;
  maker: MakerMatch;
  categoryId?: string;
  outcome: ImportOutcome;
  /** What the import writes for this row, when it is not skipped. */
  product?: ImportProductInput;
}

/** A draft product the import route creates. */
export interface ImportProductInput {
  importKey: string;
  name: string;
  artistId: string;
  categoryId?: string;
  priceCents: number;
  quantity: number;
  countVerified: boolean;
  listingMode: ListingMode;
  materials?: string[];
  notes?: string;
}

export interface ImportPreview {
  rows: ImportPreviewRow[];
  counts: { ready: number; draft: number; skip: number };
  /** Makers that need an artist record before their rows can sell. */
  makersWithoutRecord: Array<{ name: string; rowCount: number }>;
  /** Category names in the file with no category record (imported uncategorized). */
  unknownCategories: string[];
}

/** Is a row's count an estimate that still needs a hand count? */
export function isEstimatedCount(row: Pick<InventoryImportRow, 'countConfidence' | 'countRange'>): boolean {
  return row.countConfidence !== 'high' || row.countRange.trim() !== '';
}

function withMakerGuess(notes: string, maker: MakerMatch): string {
  if (maker.kind === 'unknown' || maker.certain) return notes;
  const guess = maker.kind === 'matched' ? maker.artist.name : maker.name;
  return [`Maker guess: ${guess} (confirm, then choose the artist)`, notes]
    .filter(Boolean)
    .join('\n');
}

function cleanMaterial(raw: string): string | undefined {
  // "? green (malachite?)" is a guess, not a material to put on a listing.
  const m = raw.trim();
  if (!m || m.includes('?')) return undefined;
  return m;
}

/**
 * Resolves every row against the portal's records. `existingKeys` are the
 * import keys products already carry: those rows are skipped, so importing
 * the same file twice creates nothing new.
 */
export function buildImportPreview(
  rows: InventoryImportRow[],
  artists: Array<ImportArtist>,
  categories: Array<{ id: string; name: string }>,
  existingKeys: Set<string>
): ImportPreview {
  const out: ImportPreviewRow[] = [];
  const noRecord = new Map<string, number>();
  const unknownCategories = new Set<string>();
  const counts = { ready: 0, draft: 0, skip: 0 };

  for (const row of rows) {
    const maker = matchMaker(row.maker, artists);
    const category = matchCategory(row.category, categories);
    if (row.category && !category) unknownCategories.add(row.category);

    if (existingKeys.has(row.importKey)) {
      counts.skip++;
      out.push({ row, maker, categoryId: category?.id, outcome: { kind: 'skip' } });
      continue;
    }

    const reasons: ImportDraftReason[] = [];
    if (row.priceCents === undefined) reasons.push('noPrice');
    if (maker.kind === 'unknown') reasons.push('unknownMaker');
    if (maker.kind === 'noRecord') {
      reasons.push('makerNoRecord');
      noRecord.set(maker.name, (noRecord.get(maker.name) ?? 0) + 1);
    }
    if (maker.kind !== 'unknown' && !maker.certain) reasons.push('makerUnconfirmed');
    if (maker.kind === 'matched' && maker.artist.defaultCommissionRate === undefined) {
      reasons.push('makerNoSplit');
    }
    if (row.count === 0) reasons.push('noCount');
    else if (isEstimatedCount(row)) reasons.push('estimatedCount');

    const outcome: ImportOutcome =
      reasons.length === 0 ? { kind: 'ready' } : { kind: 'draft', reasons };
    counts[outcome.kind === 'ready' ? 'ready' : 'draft']++;

    const material = cleanMaterial(row.material);
    out.push({
      row,
      maker,
      categoryId: category?.id,
      outcome,
      product: {
        importKey: row.importKey,
        name: row.name,
        // A guessed maker is left for a person to confirm: the guess goes in
        // the notes, and with no artist the draft cannot be sold unchecked.
        artistId: maker.kind === 'matched' && maker.certain ? maker.artist.id : '',
        categoryId: category?.id,
        priceCents: row.priceCents ?? 0,
        quantity: row.count,
        countVerified: !isEstimatedCount(row),
        listingMode: row.count === 1 ? 'individual' : 'grouped',
        materials: material ? [material] : undefined,
        notes: withMakerGuess(row.notes, maker) || undefined,
      },
    });
  }

  return {
    rows: out,
    counts,
    makersWithoutRecord: [...noRecord.entries()].map(([name, rowCount]) => ({ name, rowCount })),
    unknownCategories: [...unknownCategories].sort(),
  };
}
