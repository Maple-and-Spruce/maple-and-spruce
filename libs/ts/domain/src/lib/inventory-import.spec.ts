import { describe, it, expect } from 'vitest';
import {
  buildImportPreview,
  isEstimatedCount,
  matchCategory,
  matchMaker,
  parseCsv,
  parseInventoryCsv,
} from './inventory-import';

/** A walkthrough-shaped file: product and artist data only, all invented. */
const HEADER =
  'folder,item_id,zone,display,category,name,stone_material,price,price_source,count,count_range,count_confidence,value_at_price,maker,photos,notes,square_code';
const csv = (...lines: string[]) => [HEADER, ...lines].join('\n');

const artists = [
  { id: 'a-rowan', name: 'Rowan Ashfield', defaultCommissionRate: 0.2 },
  { id: 'a-katie', name: 'Katie', defaultCommissionRate: 0.4 },
  { id: 'a-sam1', name: 'Sam Birch', defaultCommissionRate: 0.3 },
  { id: 'a-sam2', name: 'Sam Cedar', defaultCommissionRate: 0.3 },
];
const categories = [
  { id: 'c-ring', name: 'Ring' },
  { id: 'c-crochet', name: 'Crochet' },
];

describe('parseCsv', () => {
  it('handles quotes, doubled quotes, commas and newlines inside quotes, and CRLF', () => {
    const text = 'a,b,c\r\n1,"two, with comma","say ""hi""\nnext line"\r\n\r\n4,5,6\r\n';
    expect(parseCsv(text)).toEqual([
      { a: '1', b: 'two, with comma', c: 'say "hi"\nnext line' },
      { a: '4', b: '5', c: '6' },
    ]);
  });

  it('drops a byte-order mark and lower-cases the header', () => {
    expect(parseCsv('﻿Name,Price\nRing,10')).toEqual([{ name: 'Ring', price: '10' }]);
  });

  it('fills missing trailing fields with empty strings', () => {
    expect(parseCsv('a,b\n1')).toEqual([{ a: '1', b: '' }]);
  });
});

describe('parseInventoryCsv', () => {
  it('reads a row into an import row with a stable key and internal notes', () => {
    const { rows, errors } = parseInventoryCsv(
      csv(
        'w1-window,RING-LAB,Window table,W1-tray,Ring,Wire wrapped ring,Labradorite,$12.50,tag,9,8-10,med,112,Katie,IMG_1 IMG_2,"left tray, front"',
      ),
    );
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      importKey: 'w1-window/RING-LAB',
      name: 'Wire wrapped ring',
      category: 'Ring',
      material: 'Labradorite',
      priceCents: 1250,
      count: 9,
      countRange: '8-10',
      countConfidence: 'med',
      maker: 'Katie',
    });
    expect(rows[0].notes).toContain('Where: Window table, W1-tray');
    expect(rows[0].notes).toContain('Photos: IMG_1 IMG_2');
    expect(rows[0].notes).toContain('Notes: left tray, front');
  });

  it('treats a missing or zero price as no price', () => {
    const { rows } = parseInventoryCsv(
      csv('f,A,,,Crochet,Blanket,,,,2,,high,,Katie,,', 'f,B,,,Crochet,Shawl,,0,,1,,high,,Katie,,'),
    );
    expect(rows.map((r) => r.priceCents)).toEqual([undefined, undefined]);
  });

  it('reports rows without an id or name, and duplicate keys', () => {
    const { rows, errors } = parseInventoryCsv(
      csv('f,,,,Ring,No id,,10,,1,,high,,Katie,,', 'f,X,,,Ring,One,,10,,1,,high,,Katie,,', 'f,X,,,Ring,Two,,10,,1,,high,,Katie,,'),
    );
    expect(rows.map((r) => r.name)).toEqual(['One']);
    expect(errors).toEqual([
      'Line 2: needs both an item_id and a name.',
      'Line 4: f/X appears twice in the file.',
    ]);
  });

  it('refuses a file missing a required column', () => {
    const { rows, errors } = parseInventoryCsv('item_id,name\nA,Ring');
    expect(rows).toEqual([]);
    expect(errors[0]).toMatch(/missing the column\(s\): price, count, maker/);
  });

  it('refuses an empty file', () => {
    expect(parseInventoryCsv('').errors).toEqual(['The file has no rows.']);
  });
});

describe('matchMaker', () => {
  it('matches a full name or a unique first name, ignoring case', () => {
    expect(matchMaker('rowan ashfield', artists)).toMatchObject({ kind: 'matched', certain: true });
    expect(matchMaker('Rowan', artists)).toMatchObject({
      kind: 'matched',
      artist: { id: 'a-rowan' },
    });
    expect(matchMaker('Katie', artists)).toMatchObject({ artist: { id: 'a-katie' } });
  });

  it('marks a trailing question mark as a guess', () => {
    expect(matchMaker('Rowan?', artists)).toMatchObject({ kind: 'matched', certain: false });
  });

  it('treats blank or "?" as unknown', () => {
    expect(matchMaker('?', artists)).toEqual({ kind: 'unknown' });
    expect(matchMaker('  ', artists)).toEqual({ kind: 'unknown' });
  });

  it('reports a maker with no record, including an ambiguous first name', () => {
    expect(matchMaker('Judy Hart', artists)).toEqual({ kind: 'noRecord', name: 'Judy Hart', certain: true });
    expect(matchMaker('Sam', artists)).toMatchObject({ kind: 'noRecord', name: 'Sam' });
  });
});

describe('matchCategory', () => {
  it('matches by name ignoring case, and not a blank', () => {
    expect(matchCategory('ring', categories)?.id).toBe('c-ring');
    expect(matchCategory('', categories)).toBeUndefined();
    expect(matchCategory('Painting', categories)).toBeUndefined();
  });
});

describe('isEstimatedCount', () => {
  it('is false only for a high-confidence count with no range', () => {
    expect(isEstimatedCount({ countConfidence: 'high', countRange: '' })).toBe(false);
    expect(isEstimatedCount({ countConfidence: 'high', countRange: '8-10' })).toBe(true);
    expect(isEstimatedCount({ countConfidence: 'low', countRange: '' })).toBe(true);
  });
});

describe('buildImportPreview', () => {
  const { rows } = parseInventoryCsv(
    csv(
      'f,READY,,,Ring,Wire ring,Amethyst,20,tag,1,,high,20,Katie,,',
      'f,NOPRICE,,,Crochet,Blanket,,,,2,,high,,Katie,,',
      'f,GUESS,,,Crochet,Scarf,,40,,13,,med,,Rowan?,,',
      'f,NOREC,,,Painting,Watercolour,,60,,1,,high,,Judy Hart,,',
      'f,UNKNOWN,,,Ring,Odd ring,? green (malachite?),10,,3,,high,,?,,',
      'f,DONE,,,Ring,Old ring,,10,,1,,high,,Katie,,',
    ),
  );
  const preview = buildImportPreview(rows, artists, categories, new Set(['f/DONE']));
  const byKey = (k: string) => preview.rows.find((r) => r.row.importKey === `f/${k}`)!;

  it('counts ready, draft and skipped rows', () => {
    expect(preview.counts).toEqual({ ready: 1, draft: 4, skip: 1 });
  });

  it('marks a complete row ready, with an individual listing for a single piece', () => {
    const ready = byKey('READY');
    expect(ready.outcome).toEqual({ kind: 'ready' });
    expect(ready.product).toMatchObject({
      artistId: 'a-katie',
      categoryId: 'c-ring',
      priceCents: 2000,
      quantity: 1,
      countVerified: true,
      listingMode: 'individual',
      materials: ['Amethyst'],
    });
  });

  it('says why each other row is a draft', () => {
    expect(byKey('NOPRICE').outcome).toEqual({ kind: 'draft', reasons: ['noPrice'] });
    expect(byKey('GUESS').outcome).toEqual({
      kind: 'draft',
      reasons: ['makerUnconfirmed', 'estimatedCount'],
    });
    expect(byKey('NOREC').outcome).toEqual({ kind: 'draft', reasons: ['makerNoRecord'] });
    expect(byKey('UNKNOWN').outcome).toEqual({ kind: 'draft', reasons: ['unknownMaker'] });
  });

  it("keeps a row as a draft while its artist's split is not set", () => {
    const noSplit = artists.map((a) =>
      a.id === 'a-katie' ? { id: a.id, name: a.name } : a,
    );
    const p = buildImportPreview(rows, noSplit, categories, new Set(['f/DONE']));
    const ready = p.rows.find((r) => r.row.importKey === 'f/READY')!;
    expect(ready.outcome).toEqual({ kind: 'draft', reasons: ['makerNoSplit'] });
    // The maker is still chosen, so setting the split is all it needs.
    expect(ready.product?.artistId).toBe('a-katie');
  });

  it('leaves a guessed maker for a person to confirm, with the guess in the notes', () => {
    const guess = byKey('GUESS').product!;
    expect(guess.artistId).toBe('');
    expect(guess.notes).toMatch(/^Maker guess: Rowan Ashfield/);
    expect(guess.countVerified).toBe(false);
    expect(guess.listingMode).toBe('grouped');
  });

  it('keeps a guessed material off the listing', () => {
    expect(byKey('UNKNOWN').product!.materials).toBeUndefined();
  });

  it('skips a row already imported and writes nothing for it', () => {
    expect(byKey('DONE').outcome).toEqual({ kind: 'skip' });
    expect(byKey('DONE').product).toBeUndefined();
  });

  it('lists makers with no record and categories with no record', () => {
    expect(preview.makersWithoutRecord).toEqual([{ name: 'Judy Hart', rowCount: 1 }]);
    expect(preview.unknownCategories).toEqual(['Painting']);
  });
});
