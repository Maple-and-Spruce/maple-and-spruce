// @vitest-environment jsdom
/**
 * Routing rules for prepareImage. jsdom has no canvas encoder or
 * createImageBitmap, so both are stubbed; the real-browser encode is covered
 * by the `ResizesLargePhoto` story's play function.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fitWithin,
  IMAGE_SIZES,
  prepareImage,
  prepareImageWithThumbnail,
} from './prepare-image';

interface CanvasStub {
  width: number;
  height: number;
  drawImage: ReturnType<typeof vi.fn>;
  encodedTypes: string[];
}

let canvases: CanvasStub[];
/** Alpha value every pixel reports. */
let alpha: number;
/** Encoded output size the stub encoder returns. */
let encodedBytes: number;
/** When true, the stub encoder ignores a WebP request and returns PNG. */
let webpUnsupported: boolean;

function stubBitmap(width: number, height: number): void {
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ width, height, close: vi.fn() })),
  );
}

function fileOf(type: string, bytes: number): Blob {
  return new Blob([new Uint8Array(bytes)], { type });
}

beforeEach(() => {
  canvases = [];
  alpha = 255;
  encodedBytes = 1000;
  webpUnsupported = false;

  const realCreate = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
    if (tag !== 'canvas') return realCreate(tag);
    const stub: CanvasStub = {
      width: 0,
      height: 0,
      drawImage: vi.fn(),
      encodedTypes: [],
    };
    canvases.push(stub);
    return {
      get width() {
        return stub.width;
      },
      set width(v: number) {
        stub.width = v;
      },
      get height() {
        return stub.height;
      },
      set height(v: number) {
        stub.height = v;
      },
      getContext: () => ({
        drawImage: stub.drawImage,
        getImageData: (_x: number, _y: number, w: number, h: number) => ({
          data: new Uint8ClampedArray(w * h * 4).fill(alpha),
        }),
      }),
      toBlob: (cb: (b: Blob | null) => void, type: string) => {
        const actual =
          type === 'image/webp' && webpUnsupported ? 'image/png' : type;
        stub.encodedTypes.push(actual);
        cb(new Blob([new Uint8Array(encodedBytes)], { type: actual }));
      },
    } as unknown as HTMLCanvasElement;
  }) as typeof document.createElement);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('fitWithin', () => {
  it('scales the long edge down to the limit, keeping aspect ratio', () => {
    expect(fitWithin(4032, 3024, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3024, 4032, 1600)).toEqual({ width: 1200, height: 1600 });
  });

  it('never upscales', () => {
    expect(fitWithin(640, 480, 1600)).toEqual({ width: 640, height: 480 });
  });

  it('keeps at least one pixel on a very thin image', () => {
    expect(fitWithin(10000, 1, 800)).toEqual({ width: 800, height: 1 });
  });
});

describe('prepareImage', () => {
  it('resizes a large phone photo to JPEG at the requested edge', async () => {
    stubBitmap(4032, 3024);
    const result = await prepareImage(
      fileOf('image/jpeg', 4_000_000),
      IMAGE_SIZES.full,
    );
    expect(result).toMatchObject({
      contentType: 'image/jpeg',
      width: 1600,
      height: 1200,
      bytes: 1000,
    });
    expect(canvases[0].drawImage).toHaveBeenCalledWith(
      expect.anything(),
      0,
      0,
      1600,
      1200,
    );
  });

  it('turns an opaque PNG into JPEG', async () => {
    stubBitmap(3000, 2000);
    const result = await prepareImage(
      fileOf('image/png', 6_000_000),
      IMAGE_SIZES.full,
    );
    expect(result.contentType).toBe('image/jpeg');
  });

  it('keeps transparency as WebP', async () => {
    stubBitmap(3000, 2000);
    alpha = 0;
    const result = await prepareImage(
      fileOf('image/png', 6_000_000),
      IMAGE_SIZES.full,
    );
    expect(result.contentType).toBe('image/webp');
  });

  it('falls back to PNG when the browser cannot encode WebP', async () => {
    stubBitmap(3000, 2000);
    alpha = 0;
    webpUnsupported = true;
    const result = await prepareImage(
      fileOf('image/png', 6_000_000),
      IMAGE_SIZES.full,
    );
    expect(result.contentType).toBe('image/png');
  });

  it('uses PNG, not WebP, for transparency when WebP is not allowed', async () => {
    stubBitmap(3000, 2000);
    alpha = 0;
    const result = await prepareImage(fileOf('image/png', 6_000_000), {
      ...IMAGE_SIZES.full,
      allowWebp: false,
    });
    expect(result.contentType).toBe('image/png');
    expect(canvases[0].encodedTypes).toEqual(['image/png']);
  });

  it('re-encodes a small WebP when WebP is not allowed', async () => {
    stubBitmap(1200, 900);
    const result = await prepareImage(fileOf('image/webp', 100_000), {
      ...IMAGE_SIZES.full,
      allowWebp: false,
    });
    expect(result.contentType).toBe('image/jpeg');
  });

  it('passes a GIF through untouched', async () => {
    stubBitmap(3000, 2000);
    const gif = fileOf('image/gif', 2_000_000);
    const result = await prepareImage(gif, IMAGE_SIZES.full);
    expect(result).toMatchObject({
      contentType: 'image/gif',
      bytes: 2_000_000,
    });
    expect(canvases).toHaveLength(0);
  });

  it('leaves a small, already-compressed JPEG alone', async () => {
    stubBitmap(1200, 900);
    const result = await prepareImage(
      fileOf('image/jpeg', 200_000),
      IMAGE_SIZES.full,
    );
    expect(result).toMatchObject({ contentType: 'image/jpeg', bytes: 200_000 });
    expect(canvases).toHaveLength(0);
  });

  it('keeps the original when re-encoding a right-sized image would grow it', async () => {
    stubBitmap(1200, 900);
    encodedBytes = 900_000;
    const result = await prepareImage(
      fileOf('image/png', 800_000),
      IMAGE_SIZES.full,
    );
    expect(result).toMatchObject({ contentType: 'image/png', bytes: 800_000 });
  });

  it('returns base64 without the data URL prefix', async () => {
    stubBitmap(4032, 3024);
    const result = await prepareImage(
      fileOf('image/jpeg', 4_000_000),
      IMAGE_SIZES.full,
    );
    expect(result.base64.startsWith('data:')).toBe(false);
    expect(result.base64.length).toBeGreaterThan(0);
  });
});

describe('prepareImageWithThumbnail', () => {
  it('produces a full image and a card-sized thumbnail', async () => {
    stubBitmap(4032, 3024);
    const { full, thumbnail } = await prepareImageWithThumbnail(
      fileOf('image/jpeg', 4_000_000),
    );
    expect(full).toMatchObject({ width: 1600, height: 1200 });
    expect(thumbnail).toMatchObject({ width: 800, height: 600 });
  });
});
