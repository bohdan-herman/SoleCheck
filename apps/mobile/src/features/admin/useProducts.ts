import type { Product, ProductInput } from '@solecheck/contracts';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import {
  createProduct,
  fetchProduct,
  fetchProducts,
  updateProduct,
  uploadProductImage,
  type ProductsFilter,
} from '../../api/admin';
import { fetchFacets } from '../../api/catalog';
import { useSession } from '../../auth/session';
import type { PreparedPhoto } from '../../media/compress';
import { PHOTO_ERRORS } from '../../media/errors';
import { singlePhotoForm, withRetry } from '../../media/upload';
import { visitorKey } from '../listing-detail/useListing';
import { useStep } from '../steps/useStep';
import { patchOf } from './product-form';

const PRODUCTS = 'admin-products';
const PRODUCT = 'admin-product';

export function useProducts(filter: ProductsFilter) {
  const { state, withToken } = useSession();
  const query = useInfiniteQuery({
    queryKey: [PRODUCTS, visitorKey(state), filter],
    queryFn: ({ pageParam }) => withToken((token) => fetchProducts(token, filter, pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  return { query, products: query.data?.pages.flatMap((page) => page.items) ?? [] };
}

/** Never from the cache: a form must begin with the model as it is now. */
export function useProduct(id: string) {
  const { state, withToken } = useSession();
  return useQuery({
    queryKey: [PRODUCT, visitorKey(state), id],
    queryFn: () => withToken((token) => fetchProduct(token, id)),
    gcTime: 0,
  });
}

/** The brands that are being sold, as the filter of the catalogue offers them. */
export function useBrands(): readonly string[] {
  const facets = useQuery({ queryKey: ['facets'], queryFn: fetchFacets });
  return facets.data?.brands.map(({ brand }) => brand) ?? [];
}

type Save = { input: ProductInput; isArchived: boolean; photo: PreparedPhoto | null };

/**
 * The model first, then its photo. A model that has been created but whose
 * photo has not arrived is only changed by the next try, never made twice.
 */
export function useProductSave(initial: Product | null) {
  const client = useQueryClient();
  const saved = useRef(initial);
  const refresh = () => {
    for (const key of [PRODUCTS, PRODUCT, 'models', 'facets', 'badges', 'listing']) {
      void client.invalidateQueries({ queryKey: [key] });
    }
  };
  const { busy, run } = useStep<Product>({
    onDone: (product) => {
      saved.current = product;
    },
    refresh,
    failed: PHOTO_ERRORS,
  });

  async function write(token: string, { input, isArchived }: Save): Promise<Product> {
    if (!saved.current) return createProduct(token, input);
    const patch = patchOf(saved.current, input, isArchived);
    return patch ? updateProduct(token, saved.current.id, patch) : saved.current;
  }

  return {
    busy,
    save: (form: Save) =>
      run({
        request: [form.input, form.isArchived, form.photo?.uri],
        send: async (token) => {
          const product = await write(token, form);
          saved.current = product;
          const { photo } = form;
          if (!photo) return product;
          refresh();
          return withRetry(() => uploadProductImage(token, product.id, singlePhotoForm(photo)));
        },
      }),
  };
}
