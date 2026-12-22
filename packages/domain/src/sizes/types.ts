/** Size systems the app shows; the database stores EU only (decisions.md #10). */
export const SIZE_SYSTEMS = ['EU', 'US', 'UK'] as const;
export type SizeSystem = (typeof SIZE_SYSTEMS)[number];

/** The values of the `product_gender` enum; they pick the column of a brand's chart. */
export type SizeGender = 'men' | 'women' | 'unisex' | 'kids';

/**
 * One line of a brand's chart, ascending. EU is the brand's label on our
 * half-size grid: adidas, Salomon and HOKA print thirds (42 ⅔, 43 ⅓), the
 * database keeps steps of 0.5, so those are 42.5 and 43.5 here.
 */
export type SizeRow = readonly [us: number, uk: number, eu: number];

export type BrandSizeChart = {
  /** Also used for unisex pairs, which are labelled in men's US sizes. */
  men: readonly SizeRow[];
  women: readonly SizeRow[];
  /**
   * Youth («Y») sizes only. Toddler sizes (10C) reuse the same numbers, so a
   * bare number cannot name them: smaller kids' pairs show EU alone.
   */
  kids: readonly SizeRow[];
};
