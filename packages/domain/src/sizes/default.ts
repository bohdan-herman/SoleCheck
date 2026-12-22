import { NIKE_SIZES } from './nike.ts';
import type { BrandSizeChart } from './types.ts';

/**
 * For a brand without its own chart (an admin can add any brand, AD8) we use
 * Nike's: there is no common standard, so this is an approximation.
 */
export const DEFAULT_SIZES: BrandSizeChart = NIKE_SIZES;

/** Youth sizes of brands whose own youth chart we have not verified. */
export const DEFAULT_KIDS_SIZES = NIKE_SIZES.kids;
