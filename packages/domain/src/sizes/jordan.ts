import { NIKE_SIZES } from './nike.ts';
import type { BrandSizeChart } from './types.ts';

/**
 * Jordan is sold by Nike, whose size guide has no separate Jordan chart
 * (https://www.nike.com/size-fit/mens-footwear, checked 2026-12-22).
 * NOT VERIFIED against a Jordan-specific source: that Jordan pairs follow
 * Nike's chart is our assumption.
 */
export const JORDAN_SIZES: BrandSizeChart = NIKE_SIZES;
