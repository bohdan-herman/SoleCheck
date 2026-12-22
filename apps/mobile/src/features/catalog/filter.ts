import {
  ListingCondition,
  PrimaryColor,
  ProductCategory,
  ProductGender,
  SizeSystem,
  type ListingSort,
} from '@solecheck/contracts';
import { formatCount, formatCzk, formatSize, formatSizeNumber } from '@solecheck/domain';
import { z } from 'zod';
import { CATEGORY_LABELS, colorLabel, CONDITION_LABELS, GENDER_LABELS } from '../../labels/catalog';

/** api.yaml `maxItems` of brand, productId and size. */
export const MAX_FILTER_VALUES = 20;

const ModelChoiceSchema = z.object({ id: z.uuid(), brand: z.string(), label: z.string() });
/** A catalogue model picked in C2: the id for the query, the rest for its chip. */
export type ModelChoice = z.infer<typeof ModelChoiceSchema>;

/**
 * The filter of C2. Sizes stay in the system they were picked in (design D23):
 * US 9 is another EU size at every brand, so only the server can convert it.
 * A schema, because saved filters come back from the device's storage.
 */
export const CatalogFilterSchema = z.object({
  brands: z.array(z.string()).max(MAX_FILTER_VALUES),
  models: z.array(ModelChoiceSchema).max(MAX_FILTER_VALUES),
  sizeSystem: SizeSystem,
  sizes: z.array(z.number()).max(MAX_FILTER_VALUES),
  priceMin: z.number().int().nullable(),
  priceMax: z.number().int().nullable(),
  condition: ListingCondition.nullable(),
  minAiScore: z.number().int().min(2).max(10).nullable(),
  colors: z.array(PrimaryColor),
  categories: z.array(ProductCategory),
  genders: z.array(ProductGender),
  releaseYearMin: z.number().int().nullable(),
  releaseYearMax: z.number().int().nullable(),
});
export type CatalogFilter = z.infer<typeof CatalogFilterSchema>;

export const EMPTY_FILTER: CatalogFilter = {
  brands: [],
  models: [],
  sizeSystem: 'EU',
  sizes: [],
  priceMin: null,
  priceMax: null,
  condition: null,
  minAiScore: null,
  colors: [],
  categories: [],
  genders: [],
  releaseYearMin: null,
  releaseYearMax: null,
};

export type CatalogQuery = { q: string; filter: CatalogFilter; sort: ListingSort };

/** `GET /listings` parameters (api.yaml: lists repeat their key). Also the cache key, so the order is fixed. */
export function toSearchParams({ q, filter, sort }: CatalogQuery): string {
  const params = new URLSearchParams();
  const add = (key: string, value: string | number | null) => {
    if (value !== null && value !== '') params.append(key, String(value));
  };
  add('q', q);
  for (const brand of filter.brands) add('brand', brand);
  for (const model of filter.models) add('productId', model.id);
  for (const size of filter.sizes) add('size', size);
  if (filter.sizes.length > 0) add('sizeSystem', filter.sizeSystem);
  add('priceMin', filter.priceMin);
  add('priceMax', filter.priceMax);
  add('condition', filter.condition);
  add('minAiScore', filter.minAiScore);
  // Every colour means the same as none, and the API takes at most 12 of the 13.
  if (filter.colors.length < PrimaryColor.options.length) {
    for (const color of filter.colors) add('color', color);
  }
  for (const category of filter.categories) add('category', category);
  for (const gender of filter.genders) add('gender', gender);
  add('releaseYearMin', filter.releaseYearMin);
  add('releaseYearMax', filter.releaseYearMax);
  add('sort', sort);
  return params.toString();
}

export function priceLabel(min: number | null, max: number | null): string | null {
  if (min !== null && max !== null) return `${formatCount(min)} – ${formatCzk(max)}`;
  if (min !== null) return `od ${formatCzk(min)}`;
  return max === null ? null : `do ${formatCzk(max)}`;
}

export function yearsLabel(min: number | null, max: number | null): string | null {
  if (min !== null && max !== null) return `${min} – ${max}`;
  if (min !== null) return `od ${min}`;
  return max === null ? null : `do ${max}`;
}

const drop = <T>(values: readonly T[], value: T): T[] => values.filter((item) => item !== value);

/** Adds or removes one value; null when the list is full (api.yaml `maxItems`). */
export function toggleValue<T>(values: readonly T[], value: T, max = MAX_FILTER_VALUES): T[] | null {
  if (values.includes(value)) return drop(values, value);
  return values.length < max ? [...values, value] : null;
}

/** Another choice of brands; a model without its brand could never match, so it goes too. */
export function withBrands(filter: CatalogFilter, brands: string[]): CatalogFilter {
  return { ...filter, brands, models: filter.models.filter((model) => brands.includes(model.brand)) };
}

export type PriceBounds = { min: number; max: number };

/** Prices in the right order, and an end at or past the offered range means no limit there (C2.4). */
export function normalisePrice(filter: CatalogFilter, bounds: PriceBounds): CatalogFilter {
  let { priceMin, priceMax } = filter;
  if (priceMin !== null && priceMax !== null && priceMin > priceMax)
    [priceMin, priceMax] = [priceMax, priceMin];
  return {
    ...filter,
    priceMin: priceMin !== null && priceMin <= bounds.min ? null : priceMin,
    priceMax: priceMax !== null && priceMax >= bounds.max ? null : priceMax,
  };
}

/** The same choice, whatever the order it was tapped in. */
export function sameFilter(a: CatalogFilter, b: CatalogFilter): boolean {
  const key = (filter: CatalogFilter) =>
    toSearchParams({ q: '', filter, sort: 'newest' }).split('&').sort().join('&');
  return key(a) === key(b);
}

export type FilterChip = {
  key: string;
  label: string;
  kind: 'default' | 'ai';
  /** The filter without this value. */
  without: CatalogFilter;
};

/** One chip per chosen value, in the order of the C2 sections (design.md C1). */
export function filterChips(filter: CatalogFilter): FilterChip[] {
  const chips: FilterChip[] = [];
  const add = (
    key: string,
    label: string,
    change: Partial<CatalogFilter>,
    kind: FilterChip['kind'] = 'default',
  ) => chips.push({ key, label, kind, without: { ...filter, ...change } });

  for (const brand of filter.brands) {
    add(`brand:${brand}`, brand, withBrands(filter, drop(filter.brands, brand)));
  }
  for (const model of filter.models) {
    add(`model:${model.id}`, model.label, { models: drop(filter.models, model) });
  }
  for (const size of filter.sizes) {
    add(`size:${size}`, formatSize(filter.sizeSystem, size), { sizes: drop(filter.sizes, size) });
  }
  const price = priceLabel(filter.priceMin, filter.priceMax);
  if (price) add('price', price, { priceMin: null, priceMax: null });
  if (filter.condition) add('condition', CONDITION_LABELS[filter.condition], { condition: null });
  if (filter.minAiScore !== null) add('ai', `AI stav ${filter.minAiScore}+`, { minAiScore: null }, 'ai');
  for (const color of filter.colors) {
    add(`color:${color}`, colorLabel(color), { colors: drop(filter.colors, color) });
  }
  for (const category of filter.categories) {
    add(`category:${category}`, CATEGORY_LABELS[category], { categories: drop(filter.categories, category) });
  }
  for (const gender of filter.genders) {
    add(`gender:${gender}`, GENDER_LABELS[gender], { genders: drop(filter.genders, gender) });
  }
  const years = yearsLabel(filter.releaseYearMin, filter.releaseYearMax);
  if (years) add('years', years, { releaseYearMin: null, releaseYearMax: null });
  return chips;
}

/** Longest list inside one part of a saved filter's name, and the number of parts. */
const NAME_VALUES = 2;
const NAME_PARTS = 3;

function listPart(values: readonly string[]): string | null {
  if (values.length === 0) return null;
  const rest = values.length - NAME_VALUES;
  return values.slice(0, NAME_VALUES).join(', ') + (rest > 0 ? ` +${rest}` : '');
}

/** The automatic name of a saved filter (design.md C4): «Nike, Jordan · EU 43 · do 6 000 Kč». */
export function filterName(filter: CatalogFilter): string {
  const sizes = listPart(filter.sizes.map(formatSizeNumber));
  const parts = [
    listPart(filter.brands),
    listPart(filter.models.map((model) => model.label)),
    sizes && `${filter.sizeSystem} ${sizes}`,
    priceLabel(filter.priceMin, filter.priceMax),
    filter.condition && CONDITION_LABELS[filter.condition],
    filter.minAiScore !== null ? `AI stav ${filter.minAiScore}+` : null,
    listPart(filter.colors.map(colorLabel)),
    listPart(filter.categories.map((category) => CATEGORY_LABELS[category])),
    listPart(filter.genders.map((gender) => GENDER_LABELS[gender])),
    yearsLabel(filter.releaseYearMin, filter.releaseYearMax),
  ].filter((part) => part !== null);
  return parts.slice(0, NAME_PARTS).join(' · ') + (parts.length > NAME_PARTS ? ' a další' : '');
}
