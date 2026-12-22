import { DEFAULT_KIDS_SIZES } from './default.ts';
import type { BrandSizeChart } from './types.ts';

/**
 * Sources (read 2026-12-22):
 * men    https://www.reebok.com/pages/mens-shoe-size-guide (through search
 *        excerpts; UK of US 12.5, 13.5 and 14 follows the chart's constant
 *        one-size step, which the excerpts confirm for US 7–12, 13 and 15)
 * women  the EU/UK/US table on
 *        https://www.reebok.eu/en-ie/products/workout-plus-womens-sneakers-100244869-4093
 * kids   NOT VERIFIED: the general youth chart.
 *
 * Reebok's men's chart starts at US 7. Its F45 page has another unisex chart
 * that differs by half a size.
 */
export const REEBOK_SIZES: BrandSizeChart = {
  men: [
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
    [12, 11, 45.5],
    [12.5, 11.5, 46],
    [13, 12, 47],
    [13.5, 12.5, 48],
    [14, 13, 48.5],
    [15, 14, 50],
  ],
  women: [
    [3.5, 1, 33],
    [4, 1.5, 34],
    [4.5, 2, 34.5],
    [5, 2.5, 35],
    [5.5, 3, 35.5],
    [6, 3.5, 36],
    [6.5, 4, 37],
    [7, 4.5, 37.5],
    [7.5, 5, 38],
    [8, 5.5, 38.5],
    [8.5, 6, 39],
    [9, 6.5, 40],
    [9.5, 7, 40.5],
    [10, 7.5, 41],
    [10.5, 8, 42],
    [11, 8.5, 42.5],
    [11.5, 9, 43],
    [12, 9.5, 44],
    [12.5, 10, 44.5],
    [13, 10.5, 45],
    [13.5, 11, 46],
    [14, 11.5, 47],
  ],
  kids: DEFAULT_KIDS_SIZES,
};
