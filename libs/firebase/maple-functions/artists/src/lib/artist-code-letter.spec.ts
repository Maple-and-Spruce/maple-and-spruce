import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * The artist's register letter (#381): one artist per letter, and fixed once
 * the artist's stickers carry it.
 */

const mocks = vi.hoisted(() => ({
  findByCodeLetter: vi.fn(),
  findByArtistId: vi.fn(),
}));

vi.mock('@maple/firebase/database', () => ({
  ArtistRepository: { findByCodeLetter: mocks.findByCodeLetter },
  ProductRepository: { findByArtistId: mocks.findByArtistId },
}));

vi.mock('@maple/firebase/functions', () => ({
  throwInvalidArgument: (message: string) => {
    throw new Error(message);
  },
}));

import { assertCodeLetterAllowed, normalizeCodeLetter } from './artist-code-letter';

const withSku = (sku: string) => ({ variants: [{ sku }] });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findByCodeLetter.mockResolvedValue(undefined);
  mocks.findByArtistId.mockResolvedValue([]);
});

describe('normalizeCodeLetter', () => {
  it('upper-cases, and treats blank as none', () => {
    expect(normalizeCodeLetter(' l ')).toBe('L');
    expect(normalizeCodeLetter('')).toBeUndefined();
    expect(normalizeCodeLetter(undefined)).toBeUndefined();
  });
});

describe('assertCodeLetterAllowed', () => {
  it('allows a free letter on a new artist', async () => {
    await expect(assertCodeLetterAllowed('l')).resolves.toBeUndefined();
    expect(mocks.findByCodeLetter).toHaveBeenCalledWith('L');
  });

  it('refuses a letter another artist has', async () => {
    mocks.findByCodeLetter.mockResolvedValue({ id: 'artist-2' });
    await expect(assertCodeLetterAllowed('M', 'artist-1')).rejects.toThrow(
      'Another artist already has the register letter M',
    );
  });

  it('is fine with the artist keeping their own letter, in any case', async () => {
    await expect(assertCodeLetterAllowed('l', 'artist-1', 'L')).resolves.toBeUndefined();
    expect(mocks.findByCodeLetter).not.toHaveBeenCalled();
  });

  it('lets a letter change while none of its codes is in use', async () => {
    mocks.findByArtistId.mockResolvedValue([withSku('prd_abc'), withSku('K7K')]);
    await expect(assertCodeLetterAllowed('M', 'artist-1', 'L')).resolves.toBeUndefined();
  });

  it('refuses to change or clear a letter already on stickers', async () => {
    mocks.findByArtistId.mockResolvedValue([withSku('l7k')]);
    await expect(assertCodeLetterAllowed('M', 'artist-1', 'L')).rejects.toThrow(
      'The register letter L is already on this artist',
    );
    await expect(assertCodeLetterAllowed('', 'artist-1', 'L')).rejects.toThrow('cannot change');
  });
});
