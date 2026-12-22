import { DEFAULT_KIDS_SIZES } from './default.ts';
import type { BrandSizeChart } from './types.ts';

/**
 * Sources (read 2026-12-22 through search excerpts: the pages refuse
 * automated readers):
 * men    https://www.hoka.com/en/gb/size-fit-men-shoes.html
 * women  https://www.hoka.com/en/es/sizing-information.html (general chart;
 *        Clifton 10, Arahi 8 and Challenger 8 have their own, half a US size higher)
 * kids   NOT VERIFIED: the general youth chart.
 *
 * HOKA labels EU in thirds.
 */
export const HOKA_SIZES: BrandSizeChart = {
  men: [
    [6.5, 6, 39.5],
    [7, 6.5, 40],
    [7.5, 7, 40.5],
    [8, 7.5, 41.5],
    [8.5, 8, 42],
    [9, 8.5, 42.5],
    [9.5, 9, 43.5],
    [10, 9.5, 44],
    [10.5, 10, 44.5],
    [11, 10.5, 45.5],
    [11.5, 11, 46],
    [12, 11.5, 46.5],
    [12.5, 12, 47.5],
    [13, 12.5, 48],
    [13.5, 13, 48.5],
    [14, 13.5, 49.5],
    [14.5, 14, 50],
    [15, 14.5, 50.5],
    [15.5, 15, 51.5],
  ],
  women: [
    [4.5, 3, 35.5],
    [5, 3.5, 36],
    [5.5, 4, 36.5],
    [6, 4.5, 37.5],
    [6.5, 5, 38],
    [7, 5.5, 38.5],
    [7.5, 6, 39.5],
    [8, 6.5, 40],
    [8.5, 7, 40.5],
    [9, 7.5, 41.5],
    [9.5, 8, 42],
    [10, 8.5, 42.5],
    [10.5, 9, 43.5],
    [11, 9.5, 44],
    [11.5, 10, 44.5],
    [12, 10.5, 45.5],
  ],
  kids: DEFAULT_KIDS_SIZES,
};
