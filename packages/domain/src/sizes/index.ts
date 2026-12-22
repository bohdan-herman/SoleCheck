import { ADIDAS_SIZES } from './adidas.ts';
import { ASICS_SIZES } from './asics.ts';
import { CONVERSE_SIZES } from './converse.ts';
import { DEFAULT_SIZES } from './default.ts';
import { HOKA_SIZES } from './hoka.ts';
import { JORDAN_SIZES } from './jordan.ts';
import { NEW_BALANCE_SIZES } from './new-balance.ts';
import { NIKE_SIZES } from './nike.ts';
import { PUMA_SIZES } from './puma.ts';
import { REEBOK_SIZES } from './reebok.ts';
import { SALOMON_SIZES } from './salomon.ts';
import type { BrandSizeChart, SizeGender, SizeRow, SizeSystem } from './types.ts';
import { VANS_SIZES } from './vans.ts';

export { SIZE_SYSTEMS, type SizeGender, type SizeSystem } from './types.ts';

/** Sizes the database accepts (CHECK `listings_size_eu_ck`). */
export const SIZE_EU_MIN = 16;
export const SIZE_EU_MAX = 52;
export const SIZE_EU_STEP = 0.5;

const CHARTS: ReadonlyMap<string, BrandSizeChart> = new Map([
  ['nike', NIKE_SIZES],
  ['jordan', JORDAN_SIZES],
  ['adidas', ADIDAS_SIZES],
  ['new balance', NEW_BALANCE_SIZES],
  ['asics', ASICS_SIZES],
  ['puma', PUMA_SIZES],
  ['converse', CONVERSE_SIZES],
  ['vans', VANS_SIZES],
  ['salomon', SALOMON_SIZES],
  ['hoka', HOKA_SIZES],
  ['reebok', REEBOK_SIZES],
]);

function rowsFor(brand: string, gender: SizeGender): readonly SizeRow[] {
  const chart = CHARTS.get(brand.trim().toLowerCase()) ?? DEFAULT_SIZES;
  return gender === 'unisex' ? chart.men : chart[gender];
}

const COLUMN = { US: 0, UK: 1, EU: 2 } as const satisfies Record<SizeSystem, 0 | 1 | 2>;

/** The chart line closest to `value` in `column` (the smaller size on a tie), or null outside the chart. */
function closestRow(rows: readonly SizeRow[], column: 0 | 1 | 2, value: number): SizeRow | null {
  const first = rows[0];
  const last = rows.at(-1);
  if (!first || !last || value < first[column] || value > last[column]) return null;
  let best = first;
  for (const row of rows) {
    if (Math.abs(row[column] - value) < Math.abs(best[column] - value)) best = row;
  }
  return best;
}

function toHalfStep(size: number): number {
  return Math.round(size / SIZE_EU_STEP) * SIZE_EU_STEP;
}

/** EU size (in steps of 0.5) of a brand's US or UK size; null when the brand's chart does not go there. */
export function toEu(brand: string, system: SizeSystem, size: number, gender: SizeGender): number | null {
  if (system === 'EU') {
    const eu = toHalfStep(size);
    return eu >= SIZE_EU_MIN && eu <= SIZE_EU_MAX ? eu : null;
  }
  return closestRow(rowsFor(brand, gender), COLUMN[system], size)?.[COLUMN.EU] ?? null;
}

/** What the brand prints on a pair of this EU size; null outside the brand's chart. */
export function fromEu(brand: string, system: SizeSystem, sizeEu: number, gender: SizeGender): number | null {
  if (system === 'EU') return sizeEu;
  return closestRow(rowsFor(brand, gender), COLUMN.EU, sizeEu)?.[COLUMN[system]] ?? null;
}

/** Every size the database accepts, ascending. */
export const EU_SIZES: readonly number[] = Array.from(
  { length: (SIZE_EU_MAX - SIZE_EU_MIN) / SIZE_EU_STEP + 1 },
  (_, index) => SIZE_EU_MIN + index * SIZE_EU_STEP,
);

/**
 * Every EU size the app labels as `size` in `system`, for the catalogue
 * filter. Unlike `toEu` it is the exact inverse of `fromEu`: a pair shown as
 * «US 8» is always found under US 8, also when the seller entered an EU size
 * between two lines of the chart, or when two lines share one UK size.
 */
export function euSizesFor(
  brand: string,
  system: SizeSystem,
  size: number,
  gender: SizeGender,
): readonly number[] {
  return EU_SIZES.filter((eu) => fromEu(brand, system, eu, gender) === size);
}

/** The US or UK sizes of a brand's chart, ascending and unique. */
export function sizesOfSystem(brand: string, system: 'US' | 'UK', gender: SizeGender): readonly number[] {
  return [...new Set(rowsFor(brand, gender).map((row) => row[COLUMN[system]]))].sort((a, b) => a - b);
}
