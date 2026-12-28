import {
  ProductInput,
  type PrimaryColor,
  type Product,
  type ProductCategory,
  type ProductGender,
  type ProductPatch,
} from '@solecheck/contracts';

/** AD8 while it is being filled in. */
export type ProductForm = {
  brand: string;
  model: string;
  colorway: string;
  primaryColor: PrimaryColor | null;
  category: ProductCategory | null;
  gender: ProductGender | null;
  sku: string;
  releaseDate: string | null;
  isArchived: boolean;
};

const EMPTY: ProductForm = {
  brand: '',
  model: '',
  colorway: '',
  primaryColor: null,
  category: null,
  gender: null,
  sku: '',
  releaseDate: null,
  isArchived: false,
};

export function formOf(product: Product | null): ProductForm {
  if (!product) return EMPTY;
  const { brand, model, colorway, primaryColor, category, gender, sku, releaseDate, isArchived } = product;
  return { brand, model, colorway, primaryColor, category, gender, sku, releaseDate, isArchived };
}

/** The whole model by the rules of the server, or null while something is missing. */
export function inputOf({ isArchived: _isArchived, ...form }: ProductForm): ProductInput | null {
  const input = ProductInput.safeParse(form);
  return input.success ? input.data : null;
}

/** Only what differs, so that a change somebody else has made meanwhile stays; null when nothing does. */
export function patchOf(product: Product, input: ProductInput, isArchived: boolean): ProductPatch | null {
  const wanted = { releaseDate: null, ...input, isArchived };
  const changes = Object.entries(wanted).filter(
    ([field, value]) => product[field as keyof Product] !== value,
  );
  return changes.length === 0 ? null : Object.fromEntries(changes);
}

export function isSkuWrong(sku: string): boolean {
  return sku !== '' && !ProductInput.shape.sku.safeParse(sku).success;
}
