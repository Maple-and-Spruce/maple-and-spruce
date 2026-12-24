import { describe, expect, it } from 'vitest';
import {
  etsyImageUrls,
  identifyingImageUrl,
  MAX_LISTING_PHOTOS,
  productPhotoPath,
  type ProductPhoto,
} from './product-photos';

const photo = (name: string): ProductPhoto => ({
  url: `https://storage.example.com/${name}.jpg`,
  storagePath: `products/p1/x/${name}.jpg`,
});
const cache = (imageUrl?: string) => ({ name: 'Teal cowl', imageUrl, syncedAt: new Date() });

describe('productPhotoPath', () => {
  it('keeps each kind in its own folder under the product', () => {
    expect(productPhotoPath('p1', 'identification', 'a', 'jpg')).toBe(
      'products/p1/identification/a.jpg',
    );
    expect(productPhotoPath('p1', 'listing', 'b', 'png')).toBe('products/p1/listing/b.png');
  });
});

describe('identifyingImageUrl', () => {
  it('prefers the identification photo over Square and listing photos', () => {
    expect(
      identifyingImageUrl({
        identificationPhoto: photo('id'),
        listingPhotos: [photo('l1')],
        squareCache: cache('https://square.example.com/sq.jpg'),
      }),
    ).toBe(photo('id').url);
  });

  it("falls back to Square's image, then the first listing photo", () => {
    expect(identifyingImageUrl({ squareCache: cache('https://square.example.com/sq.jpg') })).toBe(
      'https://square.example.com/sq.jpg',
    );
    expect(identifyingImageUrl({ listingPhotos: [photo('l1')], squareCache: cache() })).toBe(
      photo('l1').url,
    );
    expect(identifyingImageUrl({ squareCache: cache() })).toBeUndefined();
  });
});

describe('etsyImageUrls', () => {
  it('uses the listing photos, in order', () => {
    expect(
      etsyImageUrls({
        identificationPhoto: photo('id'),
        listingPhotos: [photo('l1'), photo('l2')],
        squareCache: cache('https://square.example.com/sq.jpg'),
      }),
    ).toEqual([photo('l1').url, photo('l2').url]);
  });

  it('never sends the identification photo, even by way of Square', () => {
    // Once a product has one, Square's image is that same shelf crop.
    expect(
      etsyImageUrls({
        identificationPhoto: photo('id'),
        squareCache: cache('https://square.example.com/sq.jpg'),
      }),
    ).toEqual([]);
  });

  it("keeps Square's image for a product photographed before the split", () => {
    expect(etsyImageUrls({ squareCache: cache('https://square.example.com/sq.jpg') })).toEqual([
      'https://square.example.com/sq.jpg',
    ]);
  });

  it("stops at Etsy's limit", () => {
    const many = Array.from({ length: MAX_LISTING_PHOTOS + 2 }, (_, i) => photo(`l${i}`));
    expect(etsyImageUrls({ listingPhotos: many, squareCache: cache() })).toHaveLength(
      MAX_LISTING_PHOTOS,
    );
  });
});
