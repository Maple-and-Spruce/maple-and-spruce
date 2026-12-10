import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Product, ProductPhoto } from '@maple/ts/domain';
import type { FunctionContext } from '@maple/firebase/functions';
import type { SquareSecrets, SquareStrings } from '@maple/firebase/square';

/**
 * Product photos: an identification photo is for recognising the piece, so it
 * goes to Square (the register tile); listing photos are for selling it, so
 * they stay out of Square.
 */

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  setPhotos: vi.fn(),
  updateSquareCache: vi.fn(),
  uploadImage: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  download: vi.fn(),
  getMetadata: vi.fn(),
  file: vi.fn(),
}));

vi.mock('@maple/firebase/database', () => ({
  ProductRepository: {
    findById: mocks.findById,
    setPhotos: mocks.setPhotos,
    updateSquareCache: mocks.updateSquareCache,
  },
}));

vi.mock('@maple/firebase/square', () => ({
  Square: class {
    catalogService = { uploadImage: mocks.uploadImage };
  },
}));

vi.mock('@maple/firebase/functions', () => ({
  FirebaseProject: { storageBucket: 'test-bucket' },
  throwNotFound: (entity: string, id: string) => {
    throw new Error(`${entity} not found: ${id}`);
  },
  throwInvalidArgument: (message: string) => {
    throw new Error(message);
  },
  throwValidationError: (errors: unknown) => {
    throw new Error(`invalid: ${JSON.stringify(errors)}`);
  },
}));

vi.mock('firebase-admin/storage', () => ({
  getStorage: () => ({
    bucket: () => ({
      name: 'test-bucket',
      file: (path: string) => {
        mocks.file(path);
        return {
          save: mocks.save,
          delete: mocks.remove,
          download: mocks.download,
          getMetadata: mocks.getMetadata,
        };
      },
    }),
  }),
}));

import {
  removeProductPhoto,
  sendIdentificationPhotoToSquare,
  uploadProductPhoto,
} from './product-photos';
import { Square } from '@maple/firebase/square';

const ctx = {} as FunctionContext;
const secrets = {} as SquareSecrets;
const strings = {} as SquareStrings;
// A one-pixel PNG, so the upload validation sees a real image.
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const oldPhoto: ProductPhoto = {
  url: 'https://storage.example.com/old.jpg',
  storagePath: 'products/prod-1/identification/old.jpg',
  source: 'upload',
};

function product(over: Partial<Product> = {}): Product {
  return {
    id: 'prod-1',
    artistId: 'artist-1',
    status: 'draft',
    squareItemId: '',
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    variants: [{ id: 'v1', label: 'Regular', sku: 'K3', priceCents: 2000, quantity: 1 }],
    squareCache: { name: 'Teal cowl', syncedAt: new Date('2026-12-01T00:00:00Z') },
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.save.mockResolvedValue(undefined);
  mocks.remove.mockResolvedValue(undefined);
  mocks.download.mockResolvedValue([Buffer.from('jpeg-bytes')]);
  mocks.getMetadata.mockResolvedValue([{ contentType: 'image/jpeg' }]);
  mocks.uploadImage.mockResolvedValue({
    squareImageId: 'IMG-1',
    imageUrl: 'https://square.example.com/img.jpg',
    squareCatalogVersion: 12,
  });
  mocks.setPhotos.mockImplementation(async (_id: string, photos: Partial<Product>) => {
    const base = mocks.findById.mock.results[0]
      ? await mocks.findById.mock.results[0].value
      : product();
    return {
      ...base,
      ...photos,
      identificationPhoto:
        photos.identificationPhoto === null
          ? undefined
          : (photos.identificationPhoto ?? base.identificationPhoto),
    };
  });
});

describe('uploadProductPhoto', () => {
  it("stores a draft's identification photo without touching Square", async () => {
    mocks.findById.mockResolvedValue(product());

    const result = await uploadProductPhoto(
      { productId: 'prod-1', kind: 'identification', imageBase64: PNG, contentType: 'image/png', source: 'walkthrough' },
      ctx,
      secrets,
      strings,
    );

    const path = mocks.file.mock.calls[0][0] as string;
    expect(path).toMatch(/^products\/prod-1\/identification\/.+\.png$/);
    expect(result.photo.storagePath).toBe(path);
    expect(result.photo.source).toBe('walkthrough');
    expect(result.photo.url).toContain('token=');
    expect(mocks.setPhotos).toHaveBeenCalledWith('prod-1', { identificationPhoto: result.photo });
    expect(mocks.uploadImage).not.toHaveBeenCalled();
  });

  it('replaces the old identification photo and deletes its file', async () => {
    mocks.findById.mockResolvedValue(product({ identificationPhoto: oldPhoto }));

    await uploadProductPhoto(
      { productId: 'prod-1', kind: 'identification', imageBase64: PNG, contentType: 'image/png' },
      ctx,
      secrets,
      strings,
    );

    expect(mocks.file).toHaveBeenCalledWith(oldPhoto.storagePath);
    expect(mocks.remove).toHaveBeenCalledTimes(1);
  });

  it("makes it Square's image when the product is in Square", async () => {
    mocks.findById.mockResolvedValue(product({ status: 'active', squareItemId: 'SQ-1' }));

    const result = await uploadProductPhoto(
      { productId: 'prod-1', kind: 'identification', imageBase64: PNG, contentType: 'image/png' },
      ctx,
      secrets,
      strings,
    );

    expect(mocks.uploadImage).toHaveBeenCalledWith(
      expect.objectContaining({ squareItemId: 'SQ-1', isPrimary: true, caption: 'Teal cowl' }),
    );
    expect(mocks.updateSquareCache).toHaveBeenCalledWith(
      'prod-1',
      { imageUrl: 'https://square.example.com/img.jpg' },
      12,
    );
    expect(result.product.squareCache.imageUrl).toBe('https://square.example.com/img.jpg');
  });

  it('adds a listing photo to the end of the list and keeps it out of Square', async () => {
    const first: ProductPhoto = { url: 'https://storage.example.com/l1.jpg', storagePath: 'products/prod-1/listing/l1.jpg' };
    mocks.findById.mockResolvedValue(
      product({ status: 'active', squareItemId: 'SQ-1', listingPhotos: [first] }),
    );

    const result = await uploadProductPhoto(
      { productId: 'prod-1', kind: 'listing', imageBase64: PNG, contentType: 'image/png' },
      ctx,
      secrets,
      strings,
    );

    expect(result.photo.storagePath).toMatch(/^products\/prod-1\/listing\//);
    expect(mocks.setPhotos).toHaveBeenCalledWith('prod-1', {
      listingPhotos: [first, result.photo],
    });
    expect(mocks.uploadImage).not.toHaveBeenCalled();
  });

  it('refuses an eleventh listing photo', async () => {
    const ten = Array.from({ length: 10 }, (_, i) => ({ url: `u${i}`, storagePath: `p${i}` }));
    mocks.findById.mockResolvedValue(product({ listingPhotos: ten }));

    await expect(
      uploadProductPhoto(
        { productId: 'prod-1', kind: 'listing', imageBase64: PNG, contentType: 'image/png' },
        ctx,
        secrets,
        strings,
      ),
    ).rejects.toThrow('at most 10 listing photos');
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('refuses a format Square cannot take, before storing anything', async () => {
    await expect(
      uploadProductPhoto(
        { productId: 'prod-1', kind: 'identification', imageBase64: PNG, contentType: 'image/webp' },
        ctx,
        secrets,
        strings,
      ),
    ).rejects.toThrow('invalid');
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('refuses an unknown kind', async () => {
    await expect(
      uploadProductPhoto(
        // @ts-expect-error -- a client sending something else
        { productId: 'prod-1', kind: 'hero', imageBase64: PNG, contentType: 'image/png' },
        ctx,
        secrets,
        strings,
      ),
    ).rejects.toThrow('kind must be');
  });
});

describe('sendIdentificationPhotoToSquare', () => {
  it('does nothing for a product with no identification photo', async () => {
    const p = product({ status: 'active', squareItemId: 'SQ-1' });
    expect(await sendIdentificationPhotoToSquare(p, new Square(secrets, strings))).toBe(p);
    expect(mocks.uploadImage).not.toHaveBeenCalled();
  });

  it('never fails a sale over a picture', async () => {
    mocks.uploadImage.mockRejectedValue(new Error('Square is down'));
    const p = product({ status: 'active', squareItemId: 'SQ-1', identificationPhoto: oldPhoto });

    await expect(sendIdentificationPhotoToSquare(p, new Square(secrets, strings))).resolves.toBe(p);
  });
});

describe('removeProductPhoto', () => {
  it('removes the identification photo and deletes its file', async () => {
    mocks.findById.mockResolvedValue(product({ identificationPhoto: oldPhoto }));

    await removeProductPhoto({ productId: 'prod-1', storagePath: oldPhoto.storagePath });

    expect(mocks.setPhotos).toHaveBeenCalledWith('prod-1', { identificationPhoto: null });
    expect(mocks.file).toHaveBeenCalledWith(oldPhoto.storagePath);
    expect(mocks.remove).toHaveBeenCalled();
  });

  it('removes one listing photo and keeps the rest in order', async () => {
    const l = (n: number): ProductPhoto => ({ url: `u${n}`, storagePath: `products/prod-1/listing/${n}.jpg` });
    mocks.findById.mockResolvedValue(product({ listingPhotos: [l(1), l(2), l(3)] }));

    await removeProductPhoto({ productId: 'prod-1', storagePath: l(2).storagePath });

    expect(mocks.setPhotos).toHaveBeenCalledWith('prod-1', { listingPhotos: [l(1), l(3)] });
  });

  it("will not delete a file that is not one of the product's photos", async () => {
    mocks.findById.mockResolvedValue(product({ identificationPhoto: oldPhoto }));

    await expect(
      removeProductPhoto({ productId: 'prod-1', storagePath: 'artists/someone/photo.jpg' }),
    ).rejects.toThrow('not found');
    expect(mocks.remove).not.toHaveBeenCalled();
  });
});
