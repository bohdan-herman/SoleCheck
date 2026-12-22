import { z } from 'zod';

/**
 * Building blocks of query-string schemas. Input is what a URL carries: text,
 * or a list of texts for repeated keys. Numbers are matched as plain decimals
 * before conversion, so `''`, `0x10` or `1e3` are errors and not 0, 16, 1000.
 */
export const intParam = (min: number, max: number) =>
  z
    .string()
    .regex(/^-?\d{1,9}$/, { error: 'must be a whole number' })
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));

/** A number in steps of 0.5, e.g. a shoe size. */
export const halfStepParam = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d{1,2}(\.[05])?$/, { error: 'must be a multiple of 0.5' })
    .transform(Number)
    .pipe(z.number().min(min).max(max));

export const boolParam = z.enum(['true', 'false']).transform((value) => value === 'true');

/** A repeated key (`brand=Nike&brand=Puma`): at most `max` values, duplicates removed. */
export const listParam = <Item extends z.ZodType>(item: Item, max: number) =>
  z
    .array(item)
    .max(max)
    .transform((values) => [...new Set(values)]);

/** Search text: trimmed, 2–80 characters; iOS types ’ where the catalogue has '. */
export const SearchText = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .transform((text) => text.replaceAll('\u2019', "'"));

/**
 * Free text a person typed: trimmed, without NUL characters (Postgres cannot
 * store them), nothing left means null.
 */
export const freeText = (max: number) =>
  z
    .string()
    .max(max)
    .transform((text) => text.replaceAll('\0', '').trim() || null);
