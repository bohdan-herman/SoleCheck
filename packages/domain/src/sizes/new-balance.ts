import { DEFAULT_KIDS_SIZES } from './default.ts';
import type { BrandSizeChart } from './types.ts';

/**
 * Sources (read 2026-12-22 through search excerpts: the pages refuse
 * automated readers):
 * men    https://www.newbalance.co.uk/size-guide.html (US 4–12.5) and
 *        https://support.newbalance.com/hc/en-us/articles/212733938-Men-s-international-size-conversion (US 13–17)
 * women  https://support.newbalance.com/hc/en-us/articles/210520197-Women-s-International-Size-Conversion
 * kids   NOT VERIFIED: the general youth chart.
 */
export const NEW_BALANCE_SIZES: BrandSizeChart = {
  men: [
    [4, 3.5, 36],
    [4.5, 4, 37],
    [5, 4.5, 37.5],
    [5.5, 5, 38],
    [6, 5.5, 38.5],
    [6.5, 6, 39.5],
    [7, 6.5, 40],
    [7.5, 7, 40.5],
    [8, 7.5, 41.5],
    [8.5, 8, 42],
    [9, 8.5, 42.5],
    [9.5, 9, 43],
    [10, 9.5, 44],
    [10.5, 10, 44.5],
    [11, 10.5, 45],
    [11.5, 11, 45.5],
    [12, 11.5, 46.5],
    [12.5, 12, 47],
    [13, 12.5, 47.5],
    [14, 13.5, 49],
    [15, 14.5, 50],
    [16, 15.5, 51],
    [17, 16.5, 52],
  ],
  women: [
    [5, 3, 35],
    [5.5, 3.5, 36],
    [6, 4, 36.5],
    [6.5, 4.5, 37],
    [7, 5, 37.5],
    [7.5, 5.5, 38],
    [8, 6, 39],
    [8.5, 6.5, 40],
    [9, 7, 40.5],
    [9.5, 7.5, 41],
    [10, 8, 41.5],
    [10.5, 8.5, 42.5],
    [11, 9, 43],
    [11.5, 9.5, 43.5],
    [12, 10, 44],
    [13, 11, 45.5],
  ],
  kids: DEFAULT_KIDS_SIZES,
};
