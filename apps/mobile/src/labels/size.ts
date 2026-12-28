import type { Product } from '@solecheck/contracts';
import { fromEu, type SizeSystem } from '@solecheck/domain';

/**
 * A pair is always sold by its EU size; this is the same size elsewhere, by
 * the brand's chart. The system chosen in U10 comes first (design.md C5). One
 * the chart does not reach is left out.
 */
export function otherSizes(
  { brand, gender }: Pick<Product, 'brand' | 'gender'>,
  sizeEu: number,
  preferred: SizeSystem,
): { system: SizeSystem; size: number }[] {
  const systems = preferred === 'UK' ? (['UK', 'US'] as const) : (['US', 'UK'] as const);
  return systems.flatMap((system) => {
    const size = fromEu(brand, system, sizeEu, gender);
    return size === null ? [] : [{ system, size }];
  });
}
