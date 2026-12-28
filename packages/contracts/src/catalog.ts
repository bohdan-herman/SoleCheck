import { z } from 'zod';
import {
  Cursor,
  cursorPage,
  Limit,
  PrimaryColor,
  ProductCategory,
  ProductGender,
  SizeEu,
  Uuid,
} from './common.ts';
import { boolParam, listParam, SearchText } from './query.ts';

const IsoDate = z.iso.date();

/** A name in the catalogue; NUL characters go first, Postgres cannot store them. */
const Name = (max: number) =>
  z
    .string()
    .transform((text) => text.replaceAll('\0', '').trim())
    .pipe(z.string().min(1).max(max));

/** api.yaml `ProductInput`: a catalogue model as an admin creates it (AD8) and the seed writes it. */
export const ProductInput = z.strictObject({
  brand: Name(50),
  model: Name(100),
  colorway: Name(100),
  primaryColor: PrimaryColor,
  category: ProductCategory,
  gender: ProductGender,
  sku: z
    .string()
    .trim()
    .min(3)
    .max(30)
    .regex(/^[A-Za-z0-9 -]+$/),
  releaseDate: IsoDate.nullable().optional(),
});
export type ProductInput = z.infer<typeof ProductInput>;

/** api.yaml `ProductPatch`: what is not there stays as it is. */
export const ProductPatch = ProductInput.partial()
  .extend({ isArchived: z.boolean().optional() })
  .refine((patch) => Object.keys(patch).length > 0, { error: 'nothing to change' });
export type ProductPatch = z.infer<typeof ProductPatch>;

/** api.yaml `Product`: a catalogue model. */
export const Product = z.object({
  id: Uuid,
  brand: z.string(),
  model: z.string(),
  colorway: z.string(),
  primaryColor: PrimaryColor,
  category: ProductCategory,
  gender: ProductGender,
  sku: z.string(),
  releaseDate: IsoDate.nullable(),
  imageUrl: z.url().nullable(),
  isArchived: z.boolean(),
  /** Only in the list (`GET /products`). */
  activeListingsCount: z.number().int().optional(),
});
export type Product = z.infer<typeof Product>;

export const ProductPage = cursorPage(Product);
export type ProductPage = z.infer<typeof ProductPage>;

export const ProductSort = z.enum(['popular', 'name']);
export type ProductSort = z.infer<typeof ProductSort>;

export const BrandName = z.string().trim().min(1).max(50);
/** How many values one repeated filter key may carry (api.yaml `maxItems`). */
export const MAX_FILTER_VALUES = 20;

/** `GET /products` (operationId `listProducts`), parsed from the URL. */
export const ListProductsQuery = z.object({
  q: SearchText.optional(),
  brand: listParam(BrandName, MAX_FILTER_VALUES).optional(),
  /** Honoured for admins only; everyone else gets the live catalogue. */
  includeArchived: boolParam.default(false),
  sort: ProductSort.default('name'),
  cursor: Cursor.optional(),
  limit: Limit,
});
export type ListProductsQuery = z.output<typeof ListProductsQuery>;

/** `GET /catalog/facets` (operationId `getFacets`): what the filter can offer, over active listings. */
export const Facets = z.object({
  brands: z.array(z.object({ brand: z.string(), count: z.number().int() })),
  colors: z.array(z.object({ color: PrimaryColor, count: z.number().int() })),
  price: z.object({ min: z.number().int(), max: z.number().int() }),
  sizesEu: z.array(SizeEu),
  releaseYears: z.object({ min: z.number().int().nullable(), max: z.number().int().nullable() }),
  totalActive: z.number().int(),
});
export type Facets = z.infer<typeof Facets>;
