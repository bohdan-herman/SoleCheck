import type {
  ListingCondition,
  ListingSort,
  ListingStatus,
  PhotoAngle,
  PrimaryColor,
  ProductCategory,
  ProductGender,
} from '@solecheck/contracts';
import { COLOR_NAMES_CS } from '@solecheck/domain';

/** Czech names of the enums (design.md § 11.3). */
export const CATEGORY_LABELS: Readonly<Record<ProductCategory, string>> = {
  lifestyle: 'Lifestyle',
  running: 'Běh',
  basketball: 'Basketbal',
  skate: 'Skate',
};

export const GENDER_LABELS: Readonly<Record<ProductGender, string>> = {
  men: 'Pánské',
  women: 'Dámské',
  unisex: 'Unisex',
  kids: 'Dětské',
};

export const CONDITION_LABELS: Readonly<Record<ListingCondition, string>> = {
  new: 'Nové',
  used: 'Nošené',
};

export const ANGLE_LABELS: Readonly<Record<PhotoAngle, string>> = {
  side: 'Bok',
  toe: 'Špička',
  heel: 'Pata',
  sole: 'Podrážka',
  label: 'Štítek',
  box: 'Krabice',
};

export const STATUS_LABELS: Readonly<Record<ListingStatus, string>> = {
  draft: 'Koncept',
  checking: 'Kontroluje AI',
  active: 'Aktivní',
  sold: 'Prodáno',
  rejected: 'Zamítnuto',
  withdrawn: 'Staženo z prodeje',
};

export const SORT_LABELS: Readonly<Record<ListingSort, string>> = {
  newest: 'Nejnovější',
  price_asc: 'Nejlevnější',
  price_desc: 'Nejdražší',
  ai_desc: 'Nejvyšší AI známka',
};

/** «Černá»: in chips and on the detail with a capital letter. */
export function colorLabel(color: PrimaryColor): string {
  const name = COLOR_NAMES_CS[color];
  return name.charAt(0).toUpperCase() + name.slice(1);
}
