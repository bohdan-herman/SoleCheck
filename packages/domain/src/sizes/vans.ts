import { DEFAULT_KIDS_SIZES } from './default.ts';
import type { BrandSizeChart } from './types.ts';

/**
 * Sources (read 2026-12-22 through search excerpts: the pages refuse
 * automated readers): https://www.vans.com/en-us/help/size-charts and
 * https://www.vans.co.uk/help/size-charts.html. One unisex chart; its men's
 * column starts at US 6.5. The men's rows below that follow the rule of Vans'
 * FAQ (men's = women's − 1.5, https://www.vans.com/en-us/help/faq).
 * kids: NOT VERIFIED, the general youth chart.
 */
export const VANS_SIZES: BrandSizeChart = {
  men: [
    [3.5, 2.5, 34.5],
    [4, 3, 35],
    [4.5, 3.5, 36],
    [5, 4, 36.5],
    [5.5, 4.5, 37],
    [6, 5, 38],
    [6.5, 5.5, 38.5],
    [7, 6, 39],
    [7.5, 6.5, 40],
    [8, 7, 40.5],
    [8.5, 7.5, 41],
    [9, 8, 42],
    [9.5, 8.5, 42.5],
    [10, 9, 43],
    [10.5, 9.5, 44],
    [11, 10, 44.5],
    [11.5, 10.5, 45],
    [12, 11, 46],
    [13, 12, 47],
    [14, 13, 48],
    [15, 14, 49],
    [16, 15, 50],
  ],
  women: [
    [5, 2.5, 34.5],
    [5.5, 3, 35],
    [6, 3.5, 36],
    [6.5, 4, 36.5],
    [7, 4.5, 37],
    [7.5, 5, 38],
    [8, 5.5, 38.5],
    [8.5, 6, 39],
    [9, 6.5, 40],
    [9.5, 7, 40.5],
    [10, 7.5, 41],
    [10.5, 8, 42],
    [11, 8.5, 42.5],
    [11.5, 9, 43],
  ],
  kids: DEFAULT_KIDS_SIZES,
};
