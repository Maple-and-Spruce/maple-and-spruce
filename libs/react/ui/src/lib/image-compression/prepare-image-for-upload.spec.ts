import { describe, expect, it, vi } from 'vitest';
import {
  MAX_ORIGINAL_BYTES,
  MAX_UPLOAD_BYTES,
  fitWithin,
  prepareImageForUpload,
  toJpegName,
} from './prepare-image-for-upload';

function fakeFile(name: string, type: string, size: number): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

describe('fitWithin', () => {
  it('leaves an image already within the edge alone', () => {
    expect(fitWithin(1200, 800, 2400)).toEqual({ width: 1200, height: 800 });
  });

  it('scales a landscape phone photo by its width', () => {
    expect(fitWithin(4032, 3024, 2400)).toEqual({ width: 2400, height: 1800 });
  });

  it('scales a portrait phone photo by its height', () => {
    expect(fitWithin(3024, 4032, 2400)).toEqual({ width: 1800, height: 2400 });
  });

  it('never rounds a sliver down to zero', () => {
    expect(fitWithin(10000, 1, 2400).height).toBe(1);
  });
});

describe('toJpegName', () => {
  it('swaps the extension', () => {
    expect(toJpegName('IMG_1234.HEIC')).toBe('IMG_1234.jpg');
    expect(toJpegName('pottery wheel.png')).toBe('pottery wheel.jpg');
  });

  it('appends one when there is none', () => {
    expect(toJpegName('photo')).toBe('photo.jpg');
  });
});

describe('prepareImageForUpload', () => {
  it('hands back the compressed file', async () => {
    const original = fakeFile('IMG_1.jpg', 'image/jpeg', 14 * 1024 * 1024);
    const shrunk = fakeFile('IMG_1.jpg', 'image/jpeg', 900 * 1024);
    const compress = vi.fn().mockResolvedValue(shrunk);

    const result = await prepareImageForUpload(original, compress);

    expect(compress).toHaveBeenCalledWith(original);
    expect(result).toEqual({ ok: true, file: shrunk });
  });

  it('accepts a 15 MB phone photo that the old 5 MB check rejected', async () => {
    const original = fakeFile('IMG_2.jpg', 'image/jpeg', 15 * 1024 * 1024);
    const compress = vi
      .fn()
      .mockResolvedValue(fakeFile('IMG_2.jpg', 'image/jpeg', 1024 * 1024));

    expect((await prepareImageForUpload(original, compress)).ok).toBe(true);
  });

  it('rejects a type that is not an image without decoding it', async () => {
    const compress = vi.fn();
    const result = await prepareImageForUpload(
      fakeFile('notes.pdf', 'application/pdf', 1000),
      compress,
    );
    expect(result.ok).toBe(false);
    expect(compress).not.toHaveBeenCalled();
  });

  it('rejects an original too big to decode safely', async () => {
    const compress = vi.fn();
    const result = await prepareImageForUpload(
      fakeFile('huge.jpg', 'image/jpeg', MAX_ORIGINAL_BYTES + 1),
      compress,
    );
    expect(result).toMatchObject({ ok: false });
    expect(compress).not.toHaveBeenCalled();
  });

  it('says so when the browser cannot read the photo', async () => {
    const compress = vi.fn().mockRejectedValue(new Error('decode failed'));
    const result = await prepareImageForUpload(
      fakeFile('IMG_3.HEIC', 'image/heic', 3 * 1024 * 1024),
      compress,
    );
    expect(result).toEqual({
      ok: false,
      error: expect.stringContaining("Couldn't read this photo"),
    });
  });

  it('turns a HEIC into an uploadable JPEG', async () => {
    const jpeg = fakeFile('IMG_4.jpg', 'image/jpeg', 800 * 1024);
    const result = await prepareImageForUpload(
      fakeFile('IMG_4.HEIC', 'image/heic', 3 * 1024 * 1024),
      vi.fn().mockResolvedValue(jpeg),
    );
    expect(result).toEqual({ ok: true, file: jpeg });
  });

  it('refuses to upload a HEIC that came back unconverted', async () => {
    const heic = fakeFile('IMG_5.HEIC', 'image/heic', 3 * 1024 * 1024);
    const result = await prepareImageForUpload(
      heic,
      vi.fn().mockResolvedValue(heic),
    );
    expect(result.ok).toBe(false);
  });

  it('rejects a file still over the upload cap after compression', async () => {
    const result = await prepareImageForUpload(
      fakeFile('big.gif', 'image/gif', 8 * 1024 * 1024),
      async (file) => file,
    );
    expect(result).toMatchObject({ ok: false });
    expect(MAX_UPLOAD_BYTES).toBeLessThan(8 * 1024 * 1024);
  });
});
