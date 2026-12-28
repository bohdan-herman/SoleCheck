import { Prisma } from '../../generated/prisma/client.ts';

/** `where a and b and …`; an empty list is no condition at all. */
export function whereAll(conditions: readonly Prisma.Sql[]): Prisma.Sql {
  return conditions.length === 0 ? Prisma.empty : Prisma.sql`where ${Prisma.join([...conditions], ' and ')}`;
}

/** Longer searches do not get more precise, only more expensive. */
const MAX_TERMS = 8;

/** A LIKE pattern for text that contains `term` as it is written: `%` and `_` in it are only themselves. */
export function containing(term: string): string {
  return `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

/**
 * Every word of the search must occur in `products.search_text` (brand,
 * model, colourway, SKU; lower-cased), in any order: «dunk panda» finds
 * «Nike Dunk Low White Black (Panda)». The trigram GIN index serves the
 * LIKE patterns.
 */
export function searchConditions(q: string): Prisma.Sql[] {
  const terms = [...new Set(q.toLowerCase().split(/\s+/))].filter((term) => term.length > 0);
  return terms.slice(0, MAX_TERMS).map((term) => Prisma.sql`p.search_text like ${containing(term)}`);
}
