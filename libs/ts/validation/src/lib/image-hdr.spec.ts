import { describe, expect, it } from 'vitest';
import { fileHasHdrData, hasHdrData } from './image-hdr';

const SOI = [0xff, 0xd8];
const EOI = [0xff, 0xd9];

function ascii(text: string): number[] {
  return Array.from(text, (char) => char.charCodeAt(0));
}

/** A JPEG marker segment: FF xx, big-endian length (incl. itself), payload. */
function segment(marker: number, payload: number[]): number[] {
  const length = payload.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...payload];
}

/** Bytes that look like compressed scan data and contain no ASCII markers. */
function scanData(length: number): number[] {
  return Array.from({ length }, (_, i) => ((i * 37 + 11) % 0x7f) | 0x80);
}

function jpeg(...segments: number[][]): Uint8Array<ArrayBuffer> {
  return new Uint8Array([...SOI, ...segments.flat(), ...scanData(512), ...EOI]);
}

/** A PNG chunk: big-endian length, type, data, (unchecked) CRC. */
function chunk(type: string, data: number[]): number[] {
  const n = data.length;
  return [
    n >>> 24,
    (n >>> 16) & 0xff,
    (n >>> 8) & 0xff,
    n & 0xff,
    ...ascii(type),
    ...data,
    0,
    0,
    0,
    0,
  ];
}

function png(...chunks: number[][]): Uint8Array {
  const ihdr = chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...ihdr,
    ...chunks.flat(),
    ...chunk('IEND', []),
  ]);
}

const JFIF = segment(0xe0, ascii('JFIF\0\x01\x01\0\0\x01\0\x01\0\0'));
const EXIF = segment(0xe1, ascii('Exif\0\0MM\0*'));

describe('hasHdrData', () => {
  it('passes a plain SDR JPEG', () => {
    expect(hasHdrData(jpeg(JFIF, EXIF))).toBe(false);
  });

  it('catches an ISO 21496-1 gain map (current iPhone and Android)', () => {
    const iso = segment(0xe2, ascii('urn:iso:std:iso:ts:21496:-1\0\0\0'));
    expect(hasHdrData(jpeg(JFIF, iso))).toBe(true);
  });

  it('catches an Ultra HDR / Adobe gain map XMP block', () => {
    const xmp = segment(
      0xe1,
      ascii(
        'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:hdrgm="http://ns.adobe.com/hdr-gain-map/1.0/" hdrgm:Version="1.0"/>',
      ),
    );
    expect(hasHdrData(jpeg(JFIF, xmp))).toBe(true);
  });

  it("catches Apple's older gain map auxiliary image", () => {
    const aux = segment(
      0xe1,
      ascii('<apdi:AuxiliaryImageType>urn:com:apple:photo:2020:aux:hdrgainmap'),
    );
    expect(hasHdrData(jpeg(JFIF, aux))).toBe(true);
  });

  it('catches a Multi-Picture Format index (an embedded second image)', () => {
    const mpf = segment(0xe2, [...ascii('MPF\0'), 0x4d, 0x4d, 0x00, 0x2a]);
    expect(hasHdrData(jpeg(JFIF, mpf))).toBe(true);
  });

  it('catches a marker buried after the scan data', () => {
    const bytes = Uint8Array.from([
      ...jpeg(JFIF),
      ...SOI,
      ...segment(0xe1, ascii('hdrgm:GainMapMax="2.3"')),
      ...EOI,
    ]);
    expect(hasHdrData(bytes)).toBe(true);
  });

  it('catches a PNG with a PQ transfer', () => {
    expect(hasHdrData(png(chunk('cICP', [9, 16, 0, 1])))).toBe(true);
  });

  it('catches a PNG with an HLG transfer', () => {
    expect(hasHdrData(png(chunk('cICP', [9, 18, 0, 1])))).toBe(true);
  });

  it('catches a PNG giving HDR mastering luminance', () => {
    expect(
      hasHdrData(png(chunk('cLLI', [0, 0, 0x27, 0x10, 0, 0, 3, 0xe8]))),
    ).toBe(true);
  });

  it('passes a Display P3 screenshot PNG (wide gamut, sRGB curve)', () => {
    expect(hasHdrData(png(chunk('cICP', [12, 13, 0, 1])))).toBe(false);
  });

  it('ignores a chunk name that only turns up inside the image data', () => {
    const idat = chunk('IDAT', [...ascii('mDCVcLLI'), 1, 2, 3]);
    expect(hasHdrData(png(idat))).toBe(false);
  });

  it('handles an empty buffer', () => {
    expect(hasHdrData(new Uint8Array())).toBe(false);
  });
});

describe('fileHasHdrData', () => {
  it('reads the picked file', async () => {
    const mpf = segment(0xe2, ascii('MPF\0'));
    const hdr = new Blob([jpeg(JFIF, mpf)], { type: 'image/jpeg' });
    const sdr = new Blob([jpeg(JFIF)], { type: 'image/jpeg' });

    expect(await fileHasHdrData(hdr)).toBe(true);
    expect(await fileHasHdrData(sdr)).toBe(false);
  });
});
