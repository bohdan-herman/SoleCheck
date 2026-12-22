import type { BrandSizeChart } from './types.ts';

/**
 * Sources (read 2026-12-22):
 * men, women  https://www.adidas.co.uk/on/demandware.store/Sites-adidas-GB-Site/en_GB/Page-Include?cid=size-chart-size-shoes
 *             (through search excerpts: the page refuses automated readers)
 * kids        https://support.dtb.adidas.com/static-content/size-charts/en_GB/footwear/size-k_shoes.html
 *
 * adidas labels EU in thirds; the chart ends where the excerpts did (EU 48 ⅔).
 */
export const ADIDAS_SIZES: BrandSizeChart = {
  men: [
    [4, 3.5, 36],
    [4.5, 4, 36.5],
    [5, 4.5, 37.5],
    [5.5, 5, 38],
    [6, 5.5, 38.5],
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
  ],
  women: [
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
    [12.5, 11, 46],
    [13, 11.5, 46.5],
    [13.5, 12, 47.5],
    [14, 12.5, 48],
    [14.5, 13, 48.5],
  ],
  kids: [
    [1.5, 1, 33],
    [2, 1.5, 33.5],
    [2.5, 2, 34],
    [3, 2.5, 35],
    [3.5, 3, 35.5],
    [4, 3.5, 36],
    [4.5, 4, 36.5],
    [5, 4.5, 37.5],
    [5.5, 5, 38],
    [6, 5.5, 38.5],
    [6.5, 6, 39.5],
    [7, 6.5, 40],
    [7.5, 7, 40.5],
  ],
};
