/**
 * Spot a photo that carries HDR data, so it is re-encoded instead of passed
 * through untouched.
 *
 * Recent iPhones and Pixels save "HDR" JPEGs: an ordinary SDR picture plus a
 * second, hidden *gain map* image that tells an HDR screen how much brighter to
 * draw each pixel. Safari and Chrome honour it, so on a MacBook or iPhone the
 * photo glows far brighter than the page around it, and the rest of the
 * upcoming-classes list looks dim and grey next to it.
 *
 * A class photo has no business doing that. Re-encoding through a canvas
 * keeps only the SDR picture in sRGB, which is what every other photo on the
 * site is. The catch was the "already small" shortcut in `compressImage`: an
 * HDR photo under 1 MB and 2400 px skipped the canvas and kept its gain map.
 *
 * In a JPEG the gain map markers are searched as raw bytes: they live in
 * metadata segments stored as plain ASCII, so no parsing is needed, and a
 * false positive costs nothing worse than one extra JPEG re-encode. A PNG
 * declares HDR in a chunk, which is read properly (see `pngHasHdr`).
 */

/**
 * Byte strings that only appear in a JPEG (or HEIC/WebP) carrying a gain map.
 *
 * - ISO 21496-1 gain map (Apple iOS 18+, Android 15+, Adobe)
 * - Ultra HDR / Adobe gain map XMP namespace (Pixel, Samsung, Lightroom)
 * - Apple's own gain map auxiliary image (iOS 14-17)
 * - `MPF\0`: a Multi-Picture Format index, how a JPEG embeds a second image.
 *   A web photo has no use for a second image whatever it holds, so any MPF
 *   is treated as worth stripping.
 */
const GAIN_MAP_MARKERS = [
  'urn:iso:std:iso:ts:21496',
  'http://ns.adobe.com/hdr-gain-map/',
  'hdrgm:',
  'urn:com:apple:photo:2020:aux:hdrgainmap',
  'MPF\0',
].map((marker) => Uint8Array.from(marker, (char) => char.charCodeAt(0)));

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** ITU-T H.273 transfer characteristics that mean HDR: PQ and HLG. */
const HDR_TRANSFERS = new Set([16, 18]);

function indexOf(haystack: Uint8Array, needle: Uint8Array): number {
  const first = needle[0];
  const last = haystack.length - needle.length;
  outer: for (let i = 0; i <= last; i++) {
    if (haystack[i] !== first) continue;
    for (let j = 1; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

function isPng(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((byte, i) => bytes[i] === byte);
}

function chunkType(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(...bytes.subarray(at, at + 4));
}

/**
 * Walk a PNG's chunks up to the image data. HDR when `cICP` names a PQ or HLG
 * transfer, or when `mDCV` / `cLLI` give HDR mastering luminance.
 *
 * `cICP` alone is not enough: a macOS screenshot carries one saying "Display
 * P3, sRGB curve" (12, 13), which is wide-gamut but SDR, and the canvas maps
 * it to sRGB fine either way.
 */
function pngHasHdr(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = PNG_SIGNATURE.length;
  while (at + 8 <= bytes.length) {
    const length = view.getUint32(at);
    const type = chunkType(bytes, at + 4);
    if (type === 'IDAT' || type === 'IEND') return false;
    if (type === 'mDCV' || type === 'cLLI') return true;
    if (type === 'cICP' && HDR_TRANSFERS.has(bytes[at + 9])) return true;
    at += 12 + length;
  }
  return false;
}

/** True when the encoded image bytes carry a gain map or declare an HDR transfer. */
export function hasHdrData(bytes: Uint8Array): boolean {
  if (isPng(bytes)) return pngHasHdr(bytes);
  return GAIN_MAP_MARKERS.some((marker) => indexOf(bytes, marker) !== -1);
}

/** `hasHdrData` for a picked `File`. */
export async function fileHasHdrData(file: Blob): Promise<boolean> {
  return hasHdrData(new Uint8Array(await file.arrayBuffer()));
}
