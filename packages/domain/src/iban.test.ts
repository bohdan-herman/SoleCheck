import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { bankAccountToIban, czechAccountToIban, formatIban, ibanLast4, normalizeIban } from './iban.ts';

/** Published examples: the IBAN Registry of SWIFT, and ČNB for the Czech ones. Nobody's real accounts. */
const VALID = [
  'CZ6508000000192000145399',
  'CZ9455000000001011038930',
  'SK3112000000198742637541',
  'DE89370400440532013000',
  'AT611904300234573201',
  'GB29NWBK60161331926819',
  'FR1420041010050500013M02606',
  'PL61109010140000071219812874',
  'NL91ABNA0417164300',
  'NO9386011117947',
  'MT84MALT011000012345MTLCAST001S',
];

describe('normalizeIban', () => {
  it.each(VALID)('accepts %s', (iban) => {
    expect(normalizeIban(iban)).toBe(iban);
    expect(normalizeIban(` ${formatIban(iban).toLowerCase()} `)).toBe(iban);
  });

  it('takes the spaces a phone or a bank may put in', () => {
    expect(normalizeIban('CZ65\u00a00800\u202f0000 1920\t0014 5399')).toBe(VALID[0]);
  });

  it.each([
    ['a wrong checksum', 'CZ6508000000192000145398'],
    ['two digits swapped', 'CZ6508000000192000154399'],
    ['a digit missing', 'CZ650800000019200014539'],
    ['a digit too many', 'CZ65080000001920001453990'],
    ['the length of another country', 'SK65080000001920001453'],
    ['a country without IBANs', 'US6508000000192000145399'],
    ['something else inside', 'CZ65-0800-0000-1920-0014-5399'],
    ['a Czech number', '19-2000145399/0800'],
    ['nothing', ''],
  ])('refuses %s', (_, iban) => {
    expect(normalizeIban(iban)).toBeNull();
  });

  it('refuses the length of one country in another even when the checksum fits', () => {
    // 22 characters and divisible as they should be, but a Czech IBAN has 24.
    const digits = '370400440532013000';
    const valid = Array.from({ length: 97 }, (_, i) => `CZ${String(i + 2).padStart(2, '0')}${digits}`);
    expect(valid.map(normalizeIban).filter(Boolean)).toEqual([]);
  });

  it('finds every single wrong digit', async () => {
    const digit = fc.integer({ min: 0, max: 9 });
    await fc.assert(
      fc.property(
        fc.constantFrom('CZ6508000000192000145399'),
        fc.integer({ min: 2, max: 23 }),
        digit,
        (iban, at, d) => {
          const changed = `${iban.slice(0, at)}${d}${iban.slice(at + 1)}`;
          expect(normalizeIban(changed)).toBe(changed === iban ? iban : null);
        },
      ),
    );
  });
});

describe('czechAccountToIban', () => {
  it.each([
    ['19-2000145399/0800', 'CZ6508000000192000145399'],
    ['000019-2000145399/0800', 'CZ6508000000192000145399'],
    [' 19 - 2000145399 / 0800 ', 'CZ6508000000192000145399'],
    ['1011038930/5500', 'CZ9455000000001011038930'],
    ['0-1011038930/5500', 'CZ9455000000001011038930'],
  ])('turns %s into %s', (number, iban) => {
    expect(czechAccountToIban(number)).toBe(iban);
    expect(normalizeIban(iban)).toBe(iban);
  });

  it.each([
    ['a wrong main part', '19-2000145398/0800'],
    ['a wrong prefix', '18-2000145399/0800'],
    ['swapped digits', '19-2000154399/0800'],
    ['no bank', '19-2000145399'],
    ['a bank of three digits', '19-2000145399/800'],
    ['a bank of five digits', '19-2000145399/08000'],
    ['a prefix of seven digits', '0000019-2000145399/0800'],
    ['a main part of eleven digits', '19-02000145399/0800'],
    ['zeros only', '0000000000/0800'],
    ['letters', '19-20001453AB/0800'],
    ['an IBAN', 'CZ6508000000192000145399'],
  ])('refuses %s', (_, number) => {
    expect(czechAccountToIban(number)).toBeNull();
  });

  it('gives a valid IBAN for every valid number, with the number still in it', async () => {
    const last = Array.from({ length: 10 }, (_, digit) => digit);
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 99_999 }),
        fc.integer({ min: 11, max: 999_999_999 }),
        fc.integer({ min: 0, max: 9_999 }),
        (prefix, number, bankNumber) => {
          const bank = String(bankNumber).padStart(4, '0');
          const tried = last.flatMap((p) => last.map((n) => [`${prefix}${p}`, `${number}${n}`] as const));
          const valid = tried.flatMap(([p, n]) => {
            const iban = czechAccountToIban(`${p}-${n}/${bank}`);
            return iban === null
              ? []
              : [[iban, `${bank}${p.padStart(6, '0')}${n.padStart(10, '0')}`] as const];
          });
          // The last digit is the check: at most one fits.
          expect(valid.length).toBeLessThanOrEqual(1);
          for (const [iban, account] of valid) {
            expect(normalizeIban(iban)).toBe(iban);
            expect(iban.slice(4)).toBe(account);
          }
        },
      ),
    );
  });
});

describe('what a person types and sees', () => {
  it('takes either form', () => {
    expect(bankAccountToIban('19-2000145399/0800')).toBe('CZ6508000000192000145399');
    expect(bankAccountToIban('cz65 0800 0000 1920 0014 5399')).toBe('CZ6508000000192000145399');
    expect(bankAccountToIban('2000145399')).toBeNull();
  });

  it('is written in fours and shortened to the last four', () => {
    expect(formatIban('CZ6508000000192000145399')).toBe('CZ65 0800 0000 1920 0014 5399');
    expect(formatIban('NO9386011117947')).toBe('NO93 8601 1117 947');
    expect(ibanLast4('MT84MALT011000012345MTLCAST001S')).toBe('001S');
  });
});
