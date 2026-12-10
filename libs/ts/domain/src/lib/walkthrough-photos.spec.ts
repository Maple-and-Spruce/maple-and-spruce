import { describe, expect, it } from 'vitest';
import type { Product } from './product';
import { importKeyFromCropName, matchWalkthroughPhotos } from './walkthrough-photos';

function product(id: string, importKey?: string, over: Partial<Product> = {}): Product {
  return {
    id,
    artistId: '',
    status: 'draft',
    squareItemId: '',
    importKey,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    variants: [],
    squareCache: { name: id, syncedAt: new Date('2026-12-01T00:00:00Z') },
    ...over,
  };
}

describe('importKeyFromCropName', () => {
  it('reads <folder>__<item>.jpg as <folder>/<item>', () => {
    expect(importKeyFromCropName('sh-shelf-unit__JR-DNM.jpg')).toBe('sh-shelf-unit/JR-DNM');
    expect(importKeyFromCropName('id-crops/al-alcove__E-LTH?.jpeg')).toBe('al-alcove/E-LTH?');
  });

  it('is undefined for a file that is not a crop', () => {
    expect(importKeyFromCropName('IMG_5359.jpeg')).toBeUndefined();
    expect(importKeyFromCropName('crops.csv')).toBeUndefined();
    expect(importKeyFromCropName('__JR-DNM.jpg')).toBeUndefined();
    expect(importKeyFromCropName('a__b__c.jpg')).toBeUndefined();
  });
});

describe('matchWalkthroughPhotos', () => {
  it('gives a crop to every product carrying its key, split ones included', () => {
    const products = [
      product('cowl', 'al-alcove/COWL'),
      product('pumpkin-sm', 'pk/PUMP'),
      product('pumpkin-lg', 'pk/PUMP'),
      product('by-hand'),
    ];

    const { matches, unmatched } = matchWalkthroughPhotos(
      ['pk__PUMP.jpg', 'al-alcove__COWL.jpg', 'crops.csv', 'w1__GONE.jpg'],
      products,
    );

    expect(matches.map((m) => [m.fileName, m.product.id])).toEqual([
      ['pk__PUMP.jpg', 'pumpkin-sm'],
      ['pk__PUMP.jpg', 'pumpkin-lg'],
      ['al-alcove__COWL.jpg', 'cowl'],
    ]);
    expect(unmatched).toEqual(['crops.csv', 'w1__GONE.jpg']);
  });

  it('flags a product that already has an identification photo', () => {
    const withPhoto = product('cowl', 'al-alcove/COWL', {
      identificationPhoto: { url: 'https://storage.example.com/a.jpg', storagePath: 'p/a.jpg' },
    });
    const { matches } = matchWalkthroughPhotos(['al-alcove__COWL.jpg'], [withPhoto]);
    expect(matches[0].hasPhoto).toBe(true);
  });

  it("counts an image already in Square as a photo, so it is not replaced by default", () => {
    const inSquare = product('ring', 'pilot/A-AME', {
      squareCache: { name: 'Ring', imageUrl: 'https://square.example.com/r.jpg', syncedAt: new Date() },
    });
    const { matches } = matchWalkthroughPhotos(['pilot__A-AME.jpg'], [inSquare]);
    expect(matches[0].hasPhoto).toBe(true);
  });
});
