import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  file: vi.fn(),
}));

vi.mock('@maple/firebase/functions', () => ({
  // The admin gate is the builder's job; the handler is what is under test.
  createAdminFunction: (handler: unknown) => handler,
  FirebaseProject: { storageBucket: 'test-bucket' },
  throwValidationError: (errs: Record<string, string[]>) => {
    throw new Error(`Validation failed: ${Object.keys(errs).join(',')}`);
  },
}));

vi.mock('firebase-admin/storage', () => ({
  getStorage: () => ({
    bucket: (name: string) => ({ name, file: mocks.file }),
  }),
}));

import { uploadClassImage } from './upload-class-image';
import type {
  UploadClassImageRequest,
  UploadClassImageResponse,
} from '@maple/ts/firebase/api-types';

const upload = uploadClassImage as unknown as (
  req: UploadClassImageRequest,
) => Promise<UploadClassImageResponse>;

// A 1x1 PNG.
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const publicUrl = (path: string): string =>
  `https://firebasestorage.googleapis.com/v0/b/test-bucket/o/${encodeURIComponent(path)}?alt=media`;

describe('uploadClassImage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
    mocks.file.mockReturnValue({ save: mocks.save });
  });

  it("stores the photo under the class's folder and returns its public URL", async () => {
    const result = await upload({
      classId: 'class-1',
      imageBase64: PNG,
      contentType: 'image/jpeg',
    });

    const path = 'classes/class-1/photo_1700000000000.jpeg';
    expect(mocks.file).toHaveBeenCalledWith(path);
    expect(mocks.save).toHaveBeenCalledWith(expect.any(Buffer), {
      metadata: { contentType: 'image/jpeg' },
    });
    expect(result).toEqual({ success: true, url: publicUrl(path) });
  });

  it('stores the thumbnail beside the photo and returns both URLs', async () => {
    const result = await upload({
      classId: 'class-1',
      imageBase64: PNG,
      contentType: 'image/jpeg',
      thumbnailBase64: PNG,
      thumbnailContentType: 'image/jpeg',
    });

    const thumbPath = 'classes/class-1/photo_1700000000000_thumb.jpeg';
    expect(mocks.file).toHaveBeenCalledWith(thumbPath);
    expect(mocks.save).toHaveBeenCalledTimes(2);
    expect(result).toEqual({
      success: true,
      url: publicUrl('classes/class-1/photo_1700000000000.jpeg'),
      thumbnailUrl: publicUrl(thumbPath),
    });
  });

  it('uses a temp folder for a class not yet created', async () => {
    await upload({ imageBase64: PNG, contentType: 'image/png' });

    expect(mocks.file).toHaveBeenCalledWith(
      'classes/temp/photo_1700000000000.png',
    );
  });

  it('refuses a non-image before writing anything', async () => {
    await expect(
      upload({ imageBase64: PNG, contentType: 'text/plain' }),
    ).rejects.toThrow(/Validation failed: contentType/);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('refuses a thumbnail sent without a content type, writing nothing', async () => {
    await expect(
      upload({
        classId: 'class-1',
        imageBase64: PNG,
        contentType: 'image/jpeg',
        thumbnailBase64: PNG,
      }),
    ).rejects.toThrow(/Validation failed: thumbnailContentType/);
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
