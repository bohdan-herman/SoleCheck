import type { Product, ProductPatch } from '@solecheck/contracts';
import { ADMIN } from './admin';
import { apiError, json, type FetchMock } from './api';
import { BADGES } from './orders';
import { QUEUES } from './users';

export const productId = (n: number) => `0193f0a0-0000-7000-8040-${String(n).padStart(12, '0')}`;

export function product(n: number, overrides: Partial<Product> = {}): Product {
  return {
    id: productId(n),
    brand: 'Nike',
    model: 'Dunk Low',
    colorway: 'Panda',
    primaryColor: 'black',
    category: 'lifestyle',
    gender: 'unisex',
    sku: `DD1391-10${n}`,
    releaseDate: '2021-03-10',
    imageUrl: null,
    isArchived: false,
    ...overrides,
  };
}

const FACETS = {
  brands: ['Nike', 'Adidas'].map((brand) => ({ brand, count: 3 })),
  colors: [],
  price: { min: 0, max: 0 },
  sizesEu: [],
  releaseYears: { min: null, max: null },
  totalActive: 6,
};

/** The catalogue in memory, as the API gives it to an admin; `answer` replaces the next answer to a write. */
export function productsServer(fetchMock: FetchMock, products: Product[]) {
  const server = { products, answer: null as (() => Response) | null };
  const searches: string[] = [];
  const writes: { request: string; body: unknown }[] = [];
  const put = (changed: Product) => {
    server.products = [...server.products.filter(({ id }) => id !== changed.id), changed];
    return changed;
  };
  const write = (path: string, init: RequestInit): Response => {
    const { method = 'GET', body } = init;
    const input = body instanceof FormData ? 'photo' : (JSON.parse(body as string) as unknown);
    writes.push({ request: `${method} ${path}`, body: input });
    const { answer } = server;
    server.answer = null;
    if (answer) return answer();
    if (method === 'POST') return json(201, put({ ...product(9), ...(input as Partial<Product>) }));
    const [, id, isImage] = /^\/admin\/products\/([^/]+)(\/image)?$/.exec(path) ?? [];
    const found = server.products.find((item) => item.id === id);
    if (!found) return apiError(404, 'not_found');
    const change = isImage
      ? { imageUrl: 'https://api.example.test/api/v1/media/products%2Fx.jpg' }
      : (input as ProductPatch);
    return json(200, put({ ...found, ...(change as Partial<Product>) }));
  };
  fetchMock.mockImplementation((input, init) => {
    const { pathname, search, searchParams } = new URL(input as string);
    const path = pathname.replace('/api/v1', '');
    const respond = () => {
      if (path === '/me') return json(200, ADMIN);
      if (path === '/me/badges') return json(200, { ...BADGES, adminQueues: QUEUES });
      if (path === '/catalog/facets') return json(200, FACETS);
      if (path.startsWith('/admin/products')) return write(path, init ?? {});
      if (path === '/products') {
        searches.push(search);
        const [q, brand] = [searchParams.get('q') ?? '', searchParams.get('brand')];
        const items = server.products
          .filter((item) => searchParams.get('includeArchived') === 'true' || !item.isArchived)
          .filter((item) => `${item.model} ${item.sku}`.includes(q) && (brand ?? item.brand) === item.brand)
          .map((item) => ({ ...item, activeListingsCount: 3 }));
        return json(200, { items, nextCursor: null });
      }
      const found = server.products.find(({ id }) => path === `/products/${id}`);
      return found ? json(200, found) : apiError(404, 'not_found');
    };
    return Promise.resolve(respond());
  });
  return { server, searches, writes };
}
