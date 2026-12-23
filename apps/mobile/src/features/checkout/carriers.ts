import type { ShippingMethod } from '@solecheck/contracts';

export const CARRIERS: Record<ShippingMethod, { name: string; points: string }> = {
  zasilkovna: { name: 'Zásilkovna', points: 'výdejní místo nebo Z-BOX' },
  ppl: { name: 'PPL', points: 'Parcelshop nebo Parcelbox' },
  balikovna: { name: 'Balíkovna', points: 'pobočka nebo box' },
};
