/**
 * Bank accounts (architecture.md § 8.4): an IBAN is what is stored and sent,
 * a Czech number `[předčíslí-]číslo/kód banky` is only another way to type it.
 * Both have checksums, so a slip of a finger is found before any money leaves.
 */

/** Characters of an IBAN by country: the IBAN Registry of SWIFT (ISO 13616). */
// prettier-ignore
const LENGTHS: Readonly<Record<string, number>> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BI: 27, BR: 29, BY: 28, CH: 21,
  CR: 22, CY: 28, CZ: 24, DE: 22, DJ: 27, DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FK: 18, FO: 18,
  FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HN: 28, HR: 21, HU: 28, IE: 22, IL: 23, IQ: 23,
  IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LC: 32, LI: 21, LT: 20, LU: 20, LV: 21, LY: 25, MC: 27,
  MD: 24, ME: 22, MK: 19, MN: 20, MR: 27, MT: 31, MU: 30, NI: 28, NL: 18, NO: 15, OM: 23, PK: 24, PL: 28,
  PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, RU: 33, SA: 24, SC: 31, SD: 18, SE: 24, SI: 19, SK: 24, SM: 27,
  SO: 23, ST: 25, SV: 28, TL: 23, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20, YE: 30,
};

/** ISO 7064 MOD 97-10 of digits and letters (A = 10 … Z = 35), without ever holding the whole number. */
function mod97(text: string): number {
  let rest = 0;
  for (const char of text) {
    const value = Number.parseInt(char, 36);
    rest = (rest * (value > 9 ? 100 : 10) + value) % 97;
  }
  return rest;
}

/** The IBAN as it is stored, without spaces and in capitals; null when it cannot be one. */
export function normalizeIban(input: string): string | null {
  const iban = input.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]+$/.test(iban)) return null;
  if (iban.length !== LENGTHS[iban.slice(0, 2)]) return null;
  return mod97(iban.slice(4) + iban.slice(0, 4)) === 1 ? iban : null;
}

/** «CZ65 0800 0000 1920 0014 5399» (design.md § 11.1). */
export function formatIban(iban: string): string {
  return iban.replace(/(.{4})(?=.)/g, '$1 ');
}

/** All that is ever shown of a saved account. */
export function ibanLast4(iban: string): string {
  return iban.slice(-4);
}

/** ČNB decree 169/2011: both parts of a number are divisible by 11 when their digits are weighted. */
const PREFIX_WEIGHTS = [10, 5, 8, 4, 2, 1] as const;
const NUMBER_WEIGHTS = [6, 3, 7, 9, 10, 5, 8, 4, 2, 1] as const;

function hasChecksum(digits: string, weights: readonly number[]): boolean {
  const sum = weights.reduce((total, weight, i) => total + weight * Number(digits[i]), 0);
  return sum % 11 === 0;
}

/** At least two digits of the main part are not zero. */
const isMeaningful = (number: string) => number.replaceAll('0', '').length >= 2;

/** `19-2000145399/0800` → its IBAN; null when the number is not a valid Czech one. */
export function czechAccountToIban(input: string): string | null {
  const parts = /^(?:([0-9]{1,6})-)?([0-9]{2,10})\/([0-9]{4})$/.exec(input.replace(/\s/g, ''));
  if (!parts) return null;
  const [, prefix = '', number = '', bank = ''] = parts;
  const paddedPrefix = prefix.padStart(PREFIX_WEIGHTS.length, '0');
  const paddedNumber = number.padStart(NUMBER_WEIGHTS.length, '0');
  if (!isMeaningful(paddedNumber)) return null;
  if (!hasChecksum(paddedPrefix, PREFIX_WEIGHTS) || !hasChecksum(paddedNumber, NUMBER_WEIGHTS)) return null;
  const account = `${bank}${paddedPrefix}${paddedNumber}`;
  const check = 98 - mod97(`${account}CZ00`);
  return `CZ${String(check).padStart(2, '0')}${account}`;
}

/** The IBAN of whatever a person has typed: an IBAN or a Czech number. Only the latter has a slash. */
export function bankAccountToIban(input: string): string | null {
  return input.includes('/') ? czechAccountToIban(input) : normalizeIban(input);
}
