/**
 * Staff hours settings (`appConfig/workShifts`): the `/hours` PIN, and which
 * Square team member approved hours go to and at what rates.
 *
 * Only a salted scrypt hash of the PIN is stored. `get` never returns it.
 */
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { getDb } from './utilities/database.config';
import type { WorkShiftPaySettings } from '@maple/ts/domain';

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keyLength: number
) => Promise<Buffer>;

const KEY_LENGTH = 32;

function docRef() {
  return getDb().collection('appConfig').doc('workShifts');
}

export interface StoredWorkShiftSettings {
  hasPin: boolean;
  settings?: WorkShiftPaySettings;
}

export const WorkShiftSettingsRepository = {
  async get(): Promise<StoredWorkShiftSettings> {
    const data = (await docRef().get()).data();
    const hasPin = Boolean(data?.['pinHash']);
    if (!data?.['teamMemberId'] || !data['rateCents']) return { hasPin };
    return {
      hasPin,
      settings: {
        teamMemberId: data['teamMemberId'],
        rateCents: {
          shop: data['rateCents'].shop,
          handyman: data['rateCents'].handyman,
        },
      },
    };
  },

  /** Saves validated settings. Without a `pin` the current one stays. */
  async set(
    settings: WorkShiftPaySettings,
    pin?: string,
    updatedByUid?: string
  ): Promise<StoredWorkShiftSettings> {
    const pinFields: Record<string, string> = {};
    if (pin !== undefined) {
      const salt = randomBytes(16);
      pinFields['pinSalt'] = salt.toString('hex');
      pinFields['pinHash'] = (await scryptAsync(pin, salt, KEY_LENGTH)).toString('hex');
    }
    await docRef().set(
      {
        teamMemberId: settings.teamMemberId,
        rateCents: { shop: settings.rateCents.shop, handyman: settings.rateCents.handyman },
        ...pinFields,
        updatedAt: new Date(),
        updatedByUid: updatedByUid ?? null,
      },
      { merge: true }
    );
    return this.get();
  },

  /** False for a wrong PIN, and for any PIN before one is set. */
  async isPin(pin: string): Promise<boolean> {
    const data = (await docRef().get()).data();
    if (!data?.['pinHash'] || !data['pinSalt']) return false;
    const stored = Buffer.from(data['pinHash'], 'hex');
    const given = await scryptAsync(pin, Buffer.from(data['pinSalt'], 'hex'), KEY_LENGTH);
    return stored.length === given.length && timingSafeEqual(stored, given);
  },
};
