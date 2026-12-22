import { DEFAULT_KIDS_SIZES } from './default.ts';
import type { BrandSizeChart } from './types.ts';

/**
 * Source (read 2026-12-22 through search excerpts: the page refuses automated
 * readers): https://www.converse.com/size-chart-guide?id=men. One chart for
 * both: UK equals US men's, US women's is two sizes higher. Converse's Belgian
 * chart differs by half a size below US 4.5.
 * kids: NOT VERIFIED, the general youth chart.
 */
export const CONVERSE_SIZES: BrandSizeChart = {
  men: [
    [3, 3, 35],
    [3.5, 3.5, 36],
    [4, 4, 36.5],
    [4.5, 4.5, 37],
    [5, 5, 37.5],
    [5.5, 5.5, 38],
    [6, 6, 39],
    [6.5, 6.5, 39.5],
    [7, 7, 40],
    [7.5, 7.5, 41],
    [8, 8, 41.5],
    [8.5, 8.5, 42],
    [9, 9, 42.5],
    [9.5, 9.5, 43],
    [10, 10, 44],
    [10.5, 10.5, 44.5],
    [11, 11, 45],
    [11.5, 11.5, 46],
    [12, 12, 46.5],
    [13, 13, 48],
    [14, 14, 49],
    [15, 15, 50],
  ],
  women: [
    [5, 3, 35],
    [5.5, 3.5, 36],
    [6, 4, 36.5],
    [6.5, 4.5, 37],
    [7, 5, 37.5],
    [7.5, 5.5, 38],
    [8, 6, 39],
    [8.5, 6.5, 39.5],
    [9, 7, 40],
    [9.5, 7.5, 41],
    [10, 8, 41.5],
    [10.5, 8.5, 42],
    [11, 9, 42.5],
    [11.5, 9.5, 43],
    [12, 10, 44],
    [12.5, 10.5, 44.5],
    [13, 11, 45],
    [13.5, 11.5, 46],
    [14, 12, 46.5],
    [15, 13, 48],
  ],
  kids: DEFAULT_KIDS_SIZES,
};
