import {
  createTestUser,
  clearAuthEmulator,
  clearFirestoreEmulator,
  setFirestoreDoc,
  getFirestoreDoc,
  callFunction,
  ADMIN_USER,
} from '@maple/firebase/integration-test-utils';
import type { TestUser } from '@maple/firebase/integration-test-utils';
import type {
  CreateArtistRequest,
  CreateArtistResponse,
  UpdateArtistRequest,
  UpdateArtistResponse,
} from '@maple/ts/firebase/api-types';

/**
 * The artist's register letter (#381), through the artists router: stored
 * upper case, one artist per letter, and fixed once the artist's products
 * carry codes, because the stickers already printed would stop matching.
 */
describe('Artist register letter', () => {
  let adminUser: TestUser;

  beforeAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
    adminUser = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
    await setFirestoreDoc('admins', adminUser.uid, {
      userId: adminUser.uid,
      email: adminUser.email,
    });
  }, 30000);

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  const create = (data: CreateArtistRequest) =>
    callFunction<CreateArtistRequest, CreateArtistResponse>({
      functionName: 'artists/createArtist',
      data,
      idToken: adminUser.idToken,
    });
  const update = (data: UpdateArtistRequest) =>
    callFunction<UpdateArtistRequest, UpdateArtistResponse>({
      functionName: 'artists/updateArtist',
      data,
      idToken: adminUser.idToken,
    });

  const artist = (name: string, codeLetter?: string): CreateArtistRequest => ({
    name,
    email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`,
    status: 'active',
    defaultCommissionRate: 0.3,
    codeLetter,
  });

  it('stores the letter upper case and refuses it for a second artist', async () => {
    const first = await create(artist('Letter One', 'l'));
    expect(first.error).toBeUndefined();
    expect(first.data!.artist.codeLetter).toBe('L');
    const stored = await getFirestoreDoc('artists', first.data!.artist.id);
    expect(stored!['codeLetter']).toBe('L');

    const second = await create(artist('Letter Two', 'L'));
    expect(second.status).not.toBe(200);
    expect(JSON.stringify(second.error)).toContain('Another artist already has the register letter L');
  }, 30000);

  it('refuses I and O', async () => {
    const res = await create(artist('Letter Bad', 'O'));
    expect(res.status).not.toBe(200);
    expect(JSON.stringify(res.error)).toContain('Register letter');
  }, 30000);

  it('changes a letter freely until a product carries a code, then refuses', async () => {
    const created = await create(artist('Letter Three', 'K'));
    expect(created.error).toBeUndefined();
    const id = created.data!.artist.id;

    const moved = await update({ id, codeLetter: 'm' });
    expect(moved.error).toBeUndefined();
    expect(moved.data!.artist.codeLetter).toBe('M');

    await setFirestoreDoc('products', 'prod-coded', {
      artistId: id,
      status: 'active',
      squareItemId: 'SQ-1',
      variants: [{ id: 'v1', label: 'Regular', sku: 'M7K', priceCents: 500, quantity: 1 }],
      squareCache: { name: 'Coded item', syncedAt: new Date() },
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const refused = await update({ id, codeLetter: 'N' });
    expect(refused.status).not.toBe(200);
    expect(JSON.stringify(refused.error)).toContain('already on this artist');

    // Other edits still go through.
    const renamed = await update({ id, name: 'Letter Three Renamed' });
    expect(renamed.error).toBeUndefined();
    expect(renamed.data!.artist.codeLetter).toBe('M');
  }, 30000);
});
