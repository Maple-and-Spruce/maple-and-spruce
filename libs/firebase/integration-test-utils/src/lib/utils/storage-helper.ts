import { EMULATOR_CONFIG } from './emulator-config.js';

const PUBLIC_HOST = 'https://firebasestorage.googleapis.com';

/**
 * Download an uploaded file by the public URL a function returned, from the
 * Storage emulator instead of the real host.
 *
 * Sends no credentials, so `storage.rules` decides: this is what a visitor's
 * browser gets when the website shows the image.
 */
export function fetchStoredFile(publicUrl: string): Promise<Response> {
  if (!publicUrl.startsWith(`${PUBLIC_HOST}/`)) {
    throw new Error(`Not a Firebase Storage URL: ${publicUrl}`);
  }
  return fetch(
    publicUrl.replace(PUBLIC_HOST, `http://${EMULATOR_CONFIG.storageHost}`),
    { signal: AbortSignal.timeout(15000) }
  );
}
