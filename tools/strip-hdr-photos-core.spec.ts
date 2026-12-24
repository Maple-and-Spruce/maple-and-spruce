import { describe, expect, it } from 'vitest';
import {
  collectPhotoRefs,
  parseStorageUrl,
  planDocUpdate,
  sdrPath,
  storageUrl,
} from './strip-hdr-photos-core';

const BUCKET = 'maple-and-spruce.firebasestorage.app';
const HERO = storageUrl(BUCKET, 'classes/cls-1/photo_1.jpeg');
const SLOT0 = storageUrl(BUCKET, 'classes/cls-1/gallery/photo_2.jpeg');
const SLOT1 = storageUrl(BUCKET, 'classes/cls-1/gallery/photo_3.png');

describe('collectPhotoRefs', () => {
  it('finds the hero photo and every gallery slot on a class', () => {
    const refs = collectPhotoRefs('classes', 'cls-1', {
      name: 'Stained Glass - Studio Series',
      imageUrl: HERO,
      galleryImages: [
        { url: SLOT0, alt: 'A finished panel' },
        { url: SLOT1, alt: 'Cutting glass' },
      ],
    });
    expect(refs.map((r) => r.field)).toEqual([
      'imageUrl',
      'galleryImages[0]',
      'galleryImages[1]',
    ]);
    expect(refs[1]).toEqual({
      collection: 'classes',
      docId: 'cls-1',
      field: 'galleryImages[0]',
      url: SLOT0,
    });
  });

  it("reads an artist's or instructor's photoUrl", () => {
    expect(
      collectPhotoRefs('instructors', 'ins-1', { photoUrl: HERO }),
    ).toHaveLength(1);
  });

  it('skips empty fields and malformed gallery entries', () => {
    expect(
      collectPhotoRefs('classes', 'cls-1', {
        imageUrl: '',
        galleryImages: [null, { alt: 'no url' }],
      }),
    ).toEqual([]);
  });

  it('ignores collections it does not know', () => {
    expect(collectPhotoRefs('products', 'p-1', { imageUrl: HERO })).toEqual([]);
  });
});

describe('parseStorageUrl', () => {
  it('round-trips with storageUrl, decoding the path', () => {
    expect(parseStorageUrl(SLOT0)).toEqual({
      bucket: BUCKET,
      path: 'classes/cls-1/gallery/photo_2.jpeg',
    });
  });

  it('leaves a Webflow CDN URL alone', () => {
    expect(
      parseStorageUrl(
        'https://cdn.prod.website-files.com/abc/123_classes%252Fx%252Fphoto.jpeg',
      ),
    ).toBeUndefined();
  });

  it('rejects something that is not a URL', () => {
    expect(parseStorageUrl('not a url')).toBeUndefined();
  });
});

describe('sdrPath', () => {
  it('writes beside the original with a new name, so the URL changes', () => {
    expect(sdrPath('classes/cls-1/gallery/photo_2.jpeg')).toBe(
      'classes/cls-1/gallery/photo_2-sdr.jpg',
    );
    expect(sdrPath('artists/photo.PNG')).toBe('artists/photo-sdr.jpg');
  });
});

describe('planDocUpdate', () => {
  const NEW = storageUrl(BUCKET, 'classes/cls-1/gallery/photo_2-sdr.jpg');
  const replacements = new Map([[SLOT0, NEW]]);

  it('rewrites the whole gallery, keeping order and alt text', () => {
    const update = planDocUpdate(
      'classes',
      {
        imageUrl: HERO,
        galleryImages: [
          { url: SLOT0, alt: 'A finished panel' },
          { url: SLOT1, alt: 'Cutting glass' },
        ],
      },
      replacements,
    );
    expect(update).toEqual({
      galleryImages: [
        { url: NEW, alt: 'A finished panel' },
        { url: SLOT1, alt: 'Cutting glass' },
      ],
    });
  });

  it('replaces a single photo field', () => {
    expect(planDocUpdate('classes', { imageUrl: SLOT0 }, replacements)).toEqual(
      { imageUrl: NEW },
    );
  });

  it('returns nothing for a document with no replaced photo', () => {
    expect(
      planDocUpdate(
        'classes',
        { imageUrl: HERO, galleryImages: [{ url: SLOT1, alt: '' }] },
        replacements,
      ),
    ).toBeUndefined();
  });
});
