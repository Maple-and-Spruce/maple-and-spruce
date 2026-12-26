/**
 * `artists/uploadArtistImage`: the admin sends a photo as base64 and gets back the URL
 * the website shows.
 *
 * Runs against the Storage emulator with the real `storage.rules`. A unit test
 * mocks the bucket, so it can't show that the bytes survive or that a visitor
 * can open the URL.
 */
import {
  clearAuthEmulator,
  clearFirestoreEmulator,
  createTestUser,
  setFirestoreDoc,
  callFunction,
  callFunctionOrThrow,
  fetchStoredFile,
  ADMIN_USER,
  NON_ADMIN_USER,
} from '@maple/firebase/integration-test-utils';
import type { TestUser } from '@maple/firebase/integration-test-utils';
import type {
  UploadArtistImageRequest,
  UploadArtistImageResponse,
} from '@maple/ts/firebase/api-types';

/** A 1x1 PNG. */
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const IMAGE: UploadArtistImageRequest = {
  imageBase64: PNG,
  contentType: 'image/png',
};

describe('uploadArtistImage', () => {
  let admin: TestUser;
  let nonAdmin: TestUser;

  const send = (data: Partial<UploadArtistImageRequest>, idToken?: string) =>
    callFunction<Partial<UploadArtistImageRequest>, UploadArtistImageResponse>({
      functionName: 'artists/uploadArtistImage',
      data,
      idToken,
    });

  beforeAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
    admin = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
    nonAdmin = await createTestUser(
      NON_ADMIN_USER.email,
      NON_ADMIN_USER.password
    );
    await setFirestoreDoc('admins', admin.uid, {
      userId: admin.uid,
      email: admin.email,
    });
  });

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  it('is for admins only', async () => {
    expect((await send(IMAGE)).status).toBe(401);
    expect((await send(IMAGE, nonAdmin.idToken)).status).toBe(403);
  });

  it.each([
    ['an existing artist', 'artist-1', 'artists/artist-1/photo_'],
    ['an artist not saved yet', undefined, 'artists/temp/photo_'],
  ])('stores a photo for %s where visitors can see it', async (_case, id, path) => {
    const { url } = await callFunctionOrThrow<
      UploadArtistImageRequest,
      UploadArtistImageResponse
    >({
      functionName: 'artists/uploadArtistImage',
      data: { ...IMAGE, artistId: id },
      idToken: admin.idToken,
    });

    expect(decodeURIComponent(new URL(url).pathname)).toContain(path);
    const file = await fetchStoredFile(url);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await file.arrayBuffer()).toString('base64')).toBe(PNG);
  });

  it('refuses a file that is not an image, and an empty one', async () => {
    const pdf = await send(
      { ...IMAGE, contentType: 'application/pdf' },
      admin.idToken
    );
    const empty = await send({ contentType: 'image/png' }, admin.idToken);
    for (const result of [pdf, empty]) {
      expect(result.status).toBe(400);
      expect(result.data).toBeUndefined();
    }
  });
});
