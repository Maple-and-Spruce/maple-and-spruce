import { describe, it, expect } from 'vitest';
import {
  ARTIST_CODE_LETTERS,
  CODES_PER_LETTER,
  REGISTER_CODE_ALPHABET,
  assignRegisterCodes,
  generateRegisterCode,
  isArtistCodeLetter,
  isRegisterCode,
  needsRegisterCode,
  normalizeRegisterCode,
  takenCodeSet,
} from './register-code';

describe('the alphabet', () => {
  it('has 32 symbols and none that look alike', () => {
    expect(REGISTER_CODE_ALPHABET).toHaveLength(32);
    for (const c of ['O', '0', 'I', '1']) {
      expect(REGISTER_CODE_ALPHABET).not.toContain(c);
    }
    expect(new Set(REGISTER_CODE_ALPHABET).size).toBe(32);
  });

  it('gives each letter 1,024 codes', () => {
    expect(CODES_PER_LETTER).toBe(1024);
  });

  it('offers only letters to artists', () => {
    expect(ARTIST_CODE_LETTERS).toMatch(/^[A-Z]+$/);
    expect(ARTIST_CODE_LETTERS).toHaveLength(24);
  });
});

describe('isRegisterCode', () => {
  it('accepts a letter and two characters, in any case', () => {
    expect(isRegisterCode('L7K')).toBe(true);
    expect(isRegisterCode('l7k')).toBe(true);
    expect(isRegisterCode(' m2z ')).toBe(true);
  });

  it('refuses look-alikes, the wrong length, and a digit first', () => {
    expect(isRegisterCode('L0K')).toBe(false);
    expect(isRegisterCode('LIK')).toBe(false);
    expect(isRegisterCode('O7K')).toBe(false);
    expect(isRegisterCode('L7')).toBe(false);
    expect(isRegisterCode('L7KK')).toBe(false);
    expect(isRegisterCode('27K')).toBe(false);
    expect(isRegisterCode('prd_abc')).toBe(false);
    expect(isRegisterCode(undefined)).toBe(false);
  });
});

describe('isArtistCodeLetter', () => {
  it('accepts one usable letter in any case', () => {
    expect(isArtistCodeLetter('L')).toBe(true);
    expect(isArtistCodeLetter('m')).toBe(true);
  });

  it('refuses I, O, digits, and more than one letter', () => {
    for (const bad of ['I', 'o', '7', 'LM', '', undefined]) {
      expect(isArtistCodeLetter(bad)).toBe(false);
    }
  });
});

describe('needsRegisterCode', () => {
  it('replaces an empty or auto-generated SKU', () => {
    expect(needsRegisterCode('')).toBe(true);
    expect(needsRegisterCode(undefined)).toBe(true);
    expect(needsRegisterCode('prd_k2j4h5')).toBe(true);
  });

  it('keeps a code or a SKU typed by hand', () => {
    expect(needsRegisterCode('L7K')).toBe(false);
    expect(needsRegisterCode('RING-01')).toBe(false);
  });
});

describe('generateRegisterCode', () => {
  it('starts with the artist letter, upper-cased', () => {
    const code = generateRegisterCode('l', new Set(), () => 0);
    expect(code).toBe('L22');
    expect(isRegisterCode(code)).toBe(true);
  });

  it('skips a code that is taken, ignoring case, and records the new one', () => {
    const taken = takenCodeSet(['l22']);
    const code = generateRegisterCode('L', taken, () => 0);
    expect(code).toBe('L23');
    expect(taken.has('L23')).toBe(true);
  });

  it('never repeats across many calls', () => {
    const taken = new Set<string>();
    const codes = Array.from({ length: 300 }, () => generateRegisterCode('M', taken));
    expect(new Set(codes).size).toBe(300);
  });

  it('finds the last free code and then says the letter is full', () => {
    const taken = new Set<string>();
    for (let i = 0; i < CODES_PER_LETTER - 1; i++) generateRegisterCode('K', taken);
    expect(isRegisterCode(generateRegisterCode('K', taken))).toBe(true);
    expect(() => generateRegisterCode('K', taken)).toThrow(/Every register code for the letter K/);
  });

  it('refuses a letter that cannot be a code letter', () => {
    expect(() => generateRegisterCode('O', new Set())).toThrow();
  });
});

describe('assignRegisterCodes', () => {
  const variants = [
    { id: 'a', sku: 'prd_x1' },
    { id: 'b', sku: 'L9Q' },
    { id: 'c', sku: '' },
  ];

  it('codes only the variants that need one', () => {
    const taken = takenCodeSet(variants.map((v) => v.sku));
    const out = assignRegisterCodes(variants, 'L', taken);
    expect(out[1].sku).toBe('L9Q');
    expect(isRegisterCode(out[0].sku)).toBe(true);
    expect(isRegisterCode(out[2].sku)).toBe(true);
    expect(out[0].sku).not.toBe(out[2].sku);
  });

  it('leaves everything alone when the artist has no letter', () => {
    expect(assignRegisterCodes(variants, undefined, new Set())).toBe(variants);
  });
});

describe('normalizeRegisterCode', () => {
  it('trims and upper-cases', () => {
    expect(normalizeRegisterCode(' l7k ')).toBe('L7K');
  });
});
