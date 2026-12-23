import {
  ListingPatch,
  SizeEu,
  type ListingCondition,
  type ListingDetail,
  type MyListingSummary,
} from '@solecheck/contracts';
import {
  countCs,
  formatCount,
  LISTING_PRICE_MAX_CZK,
  LISTING_PRICE_MIN_CZK,
  PHOTO_ANGLES,
} from '@solecheck/domain';

/** What a draft still needs, and where the seller left off (design.md § 6.3). */
export type WizardStep = 'details' | 'photos' | 'summary';

type Details = Pick<MyListingSummary, 'sizeEu' | 'condition' | 'priceCzk'>;

export function hasDetails({ sizeEu, condition, priceCzk }: Details): boolean {
  return sizeEu !== null && condition !== null && priceCzk !== null;
}

export function nextStep(listing: Details, photoCount: number): WizardStep {
  if (!hasDetails(listing)) return 'details';
  return photoCount < PHOTO_ANGLES.length ? 'photos' : 'summary';
}

/** The line under a draft in P0. */
export function draftHint(listing: Details, photoCount: number): string {
  const missing = PHOTO_ANGLES.length - photoCount;
  if (missing > 0) return `Chybí ${missing === 1 ? '1 fotka' : countCs(missing, 'photo')}`;
  return hasDetails(listing) ? 'Připraveno k odeslání' : 'Chybí velikost, stav nebo cena';
}

/** The fields of P2 as typed. */
export type DetailsForm = {
  sizeEu: number | null;
  /** Text of «Jiná velikost»; null while a size from the grid is used. */
  otherSize: string | null;
  condition: ListingCondition | null;
  /** Digits only. */
  price: string;
  description: string;
};

export type DetailsField = 'size' | 'condition' | 'price';

const GRID_MIN = 35;
const GRID_MAX = 48;
export const GRID_SIZES: readonly number[] = Array.from(
  { length: (GRID_MAX - GRID_MIN) * 2 + 1 },
  (_, index) => GRID_MIN + index / 2,
);

export function formOf(listing: ListingDetail): DetailsForm {
  const { sizeEu, condition, priceCzk, description } = listing;
  const inGrid = sizeEu === null || GRID_SIZES.includes(sizeEu);
  return {
    sizeEu: inGrid ? sizeEu : null,
    otherSize: inGrid ? null : String(sizeEu).replace('.', ','),
    condition,
    price: priceCzk === null ? '' : String(priceCzk),
    description: description ?? '',
  };
}

/** The size in the form, or null while there is none the API would take. */
export function sizeOf({ sizeEu, otherSize }: DetailsForm): number | null {
  if (otherSize === null) return sizeEu;
  const text = otherSize.trim();
  if (text === '') return null;
  const parsed = SizeEu.safeParse(Number(text.replace(',', '.')));
  return parsed.success ? parsed.data : null;
}

export function priceOf({ price }: Pick<DetailsForm, 'price'>): number | null {
  const czk = price === '' ? null : Number(price);
  return czk !== null && czk >= LISTING_PRICE_MIN_CZK && czk <= LISTING_PRICE_MAX_CZK ? czk : null;
}

/** «5 890» while typing: digits apart by thousands. */
export function groupedPrice(price: string): string {
  return price === '' ? '' : formatCount(Number(price));
}

/** Only digits, without the zeros somebody typed first, and no more than the highest price has. */
export function priceDigits(text: string): string {
  return text.replace(/\D/g, '').replace(/^0+/, '').slice(0, String(LISTING_PRICE_MAX_CZK).length);
}

export function missingFields(form: DetailsForm): DetailsField[] {
  return [
    ...(sizeOf(form) === null ? (['size'] as const) : []),
    ...(form.condition === null ? (['condition'] as const) : []),
    ...(priceOf(form) === null ? (['price'] as const) : []),
  ];
}

export const FIELD_ERRORS: Readonly<Record<DetailsField, string>> = {
  size: 'Vyberte velikost.',
  condition: 'Vyberte stav.',
  price: `Cena musí být mezi ${formatCount(LISTING_PRICE_MIN_CZK)} a ${formatCount(LISTING_PRICE_MAX_CZK)}\u00a0Kč`,
};

/** What differs from the listing and is valid; null when there is nothing to save. */
export function detailsPatch(listing: ListingDetail, form: DetailsForm): ListingPatch | null {
  const sizeEu = sizeOf(form);
  const priceCzk = priceOf(form);
  const { condition } = form;
  const description = form.description.trim() === '' ? null : form.description.trim();
  const patch = {
    ...(sizeEu === null || sizeEu === listing.sizeEu ? {} : { sizeEu }),
    ...(condition === null || condition === listing.condition ? {} : { condition }),
    ...(priceCzk === null || priceCzk === listing.priceCzk ? {} : { priceCzk }),
    ...(description === listing.description ? {} : { description }),
  };
  return Object.keys(patch).length === 0 ? null : ListingPatch.parse(patch);
}
