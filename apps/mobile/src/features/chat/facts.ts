import type { Conversation } from '@solecheck/contracts';
import { formatCzk, formatSize } from '@solecheck/domain';

/** «EU 43 · AI 9/10» and the price apart, which stands out. */
export function pairFacts({ sizeEu, aiConditionScore, priceCzk }: Conversation['listing']) {
  const facts = [formatSize('EU', sizeEu), aiConditionScore === null ? null : `AI ${aiConditionScore}/10`];
  return { facts: facts.filter((fact) => fact !== null).join(' · '), price: formatCzk(priceCzk) };
}
