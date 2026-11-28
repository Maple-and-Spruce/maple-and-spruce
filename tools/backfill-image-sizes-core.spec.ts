import { describe, expect, it } from 'vitest';
import {
  buildUpdate,
  derivedPath,
  imageTargets,
  isProcessedPath,
  needsFullResize,
  publicUrlFor,
  storagePathFromUrl,
} from './backfill-image-sizes-core';

const BUCKET = 'maple-and-spruce-dev.firebasestorage.app';
const url = (path: string): string => publicUrlFor(path, BUCKET);

describe('storagePathFromUrl', () => {
  it('reads the object path back out of a public URL', () => {
    const path = 'classes/abc/photo_1.jpeg';
    expect(storagePathFromUrl(url(path), BUCKET)).toBe(path);
  });

  it('ignores another bucket and non-storage URLs', () => {
    expect(
      storagePathFromUrl(publicUrlFor('classes/a.jpg', 'other-bucket'), BUCKET)
    ).toBeUndefined();
    expect(
      storagePathFromUrl('https://example.com/a.jpg', BUCKET)
    ).toBeUndefined();
    expect(storagePathFromUrl('not a url', BUCKET)).toBeUndefined();
  });
});

describe('derivedPath / isProcessedPath', () => {
  it('writes the copy beside the original with a suffix', () => {
    expect(derivedPath('classes/a/photo_1.png', '_opt', 'jpeg')).toBe(
      'classes/a/photo_1_opt.jpeg'
    );
  });

  it('recognises its own output, and the portal thumbnail, as done', () => {
    expect(isProcessedPath('classes/a/photo_1_opt.jpeg')).toBe(true);
    expect(isProcessedPath('classes/a/photo_1_thumb.jpeg')).toBe(true);
    expect(isProcessedPath('classes/a/photo_1.jpeg')).toBe(false);
  });
});

describe('imageTargets', () => {
  it('asks for a thumbnail on a class primary image', () => {
    const targets = imageTargets('classes', {
      imageUrl: url('classes/a/photo_1.jpeg'),
    });
    expect(targets).toEqual([
      {
        field: 'imageUrl',
        url: url('classes/a/photo_1.jpeg'),
        wantsThumbnail: true,
      },
    ]);
  });

  it('skips the primary image of a class that already has a thumbnail', () => {
    const targets = imageTargets('classes', {
      imageUrl: url('classes/a/photo_1.jpeg'),
      thumbnailUrl: url('classes/a/photo_1_thumb.jpeg'),
      galleryImages: [{ url: url('classes/a/gallery/g.jpeg'), alt: '' }],
    });
    expect(targets.map((t) => t.field)).toEqual(['galleryImages']);
  });

  it('lists every gallery image with its index', () => {
    const targets = imageTargets('classCategories', {
      galleryImages: [
        { url: url('categories/c/gallery/1.jpeg'), alt: 'one' },
        { url: '', alt: 'empty is skipped' },
        { url: url('categories/c/gallery/3.jpeg'), alt: 'three' },
      ],
    });
    expect(targets.map((t) => t.index)).toEqual([0, 2]);
    expect(targets.every((t) => !t.wantsThumbnail)).toBe(true);
  });

  it('reads photoUrl for instructors and artists', () => {
    expect(
      imageTargets('instructors', { photoUrl: url('instructors/i/p.jpeg') })
    ).toHaveLength(1);
    expect(
      imageTargets('artists', { photoUrl: url('artists/a/p.jpeg') })
    ).toHaveLength(1);
  });

  it('finds nothing on a document without images', () => {
    expect(imageTargets('classes', { name: 'No photo' })).toEqual([]);
  });
});

describe('needsFullResize', () => {
  const base = { keepsAlpha: false };
  it('resizes anything over 1600 px or over 500 KB', () => {
    expect(needsFullResize({ ...base, width: 4032, height: 3024, bytes: 100 })).toBe(true);
    expect(needsFullResize({ ...base, width: 1200, height: 900, bytes: 2_000_000 })).toBe(true);
  });
  it('leaves an image that is already small', () => {
    expect(needsFullResize({ ...base, width: 1600, height: 1200, bytes: 300_000 })).toBe(false);
  });
});

describe('buildUpdate', () => {
  it('swaps the primary image and adds the thumbnail', () => {
    const update = buildUpdate({}, [
      {
        target: { field: 'imageUrl', url: 'old', wantsThumbnail: true },
        url: 'new',
        thumbnailUrl: 'thumb',
      },
    ]);
    expect(update).toEqual({ imageUrl: 'new', thumbnailUrl: 'thumb' });
  });

  it('replaces only the changed gallery entries, keeping alt text and order', () => {
    const data = {
      galleryImages: [
        { url: 'a', alt: 'first' },
        { url: 'b', alt: 'second' },
      ],
    };
    const update = buildUpdate(data, [
      {
        target: { field: 'galleryImages', index: 1, url: 'b', wantsThumbnail: false },
        url: 'b2',
      },
    ]);
    expect(update).toEqual({
      galleryImages: [
        { url: 'a', alt: 'first' },
        { url: 'b2', alt: 'second' },
      ],
    });
    // The source document is not mutated.
    expect(data.galleryImages[1].url).toBe('b');
  });
});
