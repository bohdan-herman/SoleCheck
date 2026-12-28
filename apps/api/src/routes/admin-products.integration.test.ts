import {
  ApiErrorBody,
  BrandList,
  Order,
  Product,
  ProductPage,
  WalletTransactionsPage,
  type ProductInput,
} from '@solecheck/contracts';
import { env } from 'cloudflare:workers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withSystemContext, type Tx } from '../server/db/request-context.ts';
import { MAX_UPLOAD_BYTES } from '../server/media/upload.ts';
import { apiJson } from '../test/auth.ts';
import { bodyOf, get, getMedia, uploadPhoto } from '../test/chat.ts';
import { testPrisma } from '../test/db.ts';
import { createActiveListing, createDraft } from '../test/fixtures.ts';
import { EXIF_SECRETS, testJpeg } from '../test/jpeg.ts';
import { paidPurchase } from '../test/orders.ts';
import { signedIn, type Person } from '../test/sellers.ts';
import { mockStripe } from '../test/stripe.ts';

/** plan.md M7.2: administrators keep the catalogue of models. */
const prisma = testPrisma(6);
const system = <T>(fn: (tx: Tx) => Promise<T>) => withSystemContext(prisma, fn);
let admin: Person;
let seller: Person;

beforeAll(async () => {
  [admin, seller] = await Promise.all([signedIn(prisma, { role: 'admin' }), signedIn(prisma)]);
});
afterAll(() => prisma.$disconnect());

const errorOf = async (res: Response) => `${res.status} ${ApiErrorBody.parse(await res.json()).error.code}`;
const newSku = () => `M7${crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`;
const inputOf = (overrides: Partial<ProductInput> = {}): ProductInput => ({
  brand: 'Nike',
  model: 'Dunk Low',
  colorway: 'Panda',
  primaryColor: 'black',
  category: 'lifestyle',
  gender: 'unisex',
  sku: newSku(),
  releaseDate: '2021-03-10',
  ...overrides,
});
const create = (body: unknown, { token }: Person = admin) => apiJson('/admin/products', body, { token });
const patch = (id: string, body: unknown, { token }: Person = admin) =>
  apiJson(`/admin/products/${id}`, body, { token, method: 'PATCH' });
const upload = (id: string, bytes?: BlobPart, { token }: Person = admin) =>
  uploadPhoto('PUT', `/admin/products/${id}/image`, token, bytes);
const created = async (overrides: Partial<ProductInput> = {}) =>
  Product.parse(await bodyOf(await create(inputOf(overrides)), 'post', '/admin/products', 201));
const auditOf = (targetId: string) =>
  system((tx) =>
    tx.auditLog.findMany({
      where: { targetId },
      orderBy: { id: 'asc' },
      select: { action: true, actorId: true, data: true },
    }),
  );
const facetsAreCached = async () => (await env.CACHE.get('facets:v1')) !== null;
const cacheFacets = () => env.CACHE.put('facets:v1', '{}', { expirationTtl: 60 });

describe('POST /admin/products', () => {
  it('adds a model that sellers find at once', async () => {
    await cacheFacets();
    const input = inputOf({ brand: '  New Balance ', colorway: 'Šedá\0' });
    const product = await created(input);
    expect(product).toEqual({
      ...input,
      brand: 'New Balance',
      colorway: 'Šedá',
      id: product.id,
      imageUrl: null,
      isArchived: false,
    });
    expect(await facetsAreCached()).toBe(false);
    const { items } = ProductPage.parse(await (await get(`/products?q=${input.sku}`, seller.token)).json());
    expect(items.map(({ id }) => id)).toEqual([product.id]);
    expect(await auditOf(product.id)).toEqual([{ action: 'product.create', actorId: admin.id, data: null }]);
  });

  it('may leave the release date out', async () => {
    expect((await created({ releaseDate: undefined })).releaseDate).toBeNull();
  });

  it('knows a SKU also in small letters, with other spaces and without dashes', async () => {
    const mark = newSku();
    await created({ sku: `${mark}-100` });
    for (const sku of [`${mark}-100`, `${mark.toLowerCase()} 100`, ` ${mark}100 `, `${mark} - 100`]) {
      expect(await errorOf(await create(inputOf({ sku }))), sku).toBe('409 sku_taken');
    }
    await created({ sku: `${mark}-101` });
  });

  it('adds one of two same models sent at the same time', async () => {
    for (let round = 0; round < 5; round += 1) {
      const sku = newSku();
      const answers = await Promise.all(
        [sku, sku.toLowerCase(), sku].map((same) => create(inputOf({ sku: same }))),
      );
      expect(answers.map(({ status }) => status).sort()).toEqual([201, 409, 409]);
    }
  });

  it.each([
    ['no brand', { brand: ' ' }],
    ['a colour we do not have', { primaryColor: 'ultraviolet' }],
    ['a SKU with a slash', { sku: 'DD1391/100' }],
    ['a date there is not', { releaseDate: '2021-02-30' }],
    ['something we do not know', { imageUrl: 'https://example.test/x.jpg' }],
    ['archived from the start', { isArchived: true }],
  ])('refuses %s', async (_what, wrong) => {
    expect(await errorOf(await create({ ...inputOf(), ...wrong }))).toBe('400 validation_failed');
  });
});

describe('brands', () => {
  const listed = async () =>
    BrandList.parse(await bodyOf(await get('/admin/brands', admin.token), 'get', '/admin/brands')).brands;
  const newBrand = () => `Značka ${crypto.randomUUID().slice(0, 8)}`;

  it('are listed once, also without a listing and when their only model is archived', async () => {
    const brand = newBrand();
    await created({ brand });
    await created({ brand });
    expect((await listed()).filter((name) => name === brand)).toEqual([brand]);
    const alone = newBrand();
    const archived = await created({ brand: alone });
    expect((await patch(archived.id, { isArchived: true })).status).toBe(200);
    expect(await listed()).toContain(alone);
  });

  it('keep the spelling there is, whatever the case and the spaces', async () => {
    const brand = newBrand();
    await created({ brand });
    for (const typed of [
      brand.toUpperCase(),
      brand.replace(' ', '  '),
      brand.replace(' ', '').toLowerCase(),
    ]) {
      expect((await created({ brand: typed })).brand).toBe(brand);
    }
    const other = await created();
    const res = await patch(other.id, { brand: brand.toLowerCase() });
    expect(Product.parse(await res.json()).brand).toBe(brand);
  });

  it('can be corrected on the only model that has them', async () => {
    const brand = newBrand();
    const { id } = await created({ brand: brand.toLowerCase() });
    expect(Product.parse(await (await patch(id, { brand })).json()).brand).toBe(brand);
  });

  it('get one spelling also from new models added at once', async () => {
    for (let round = 0; round < 5; round += 1) {
      const brand = newBrand();
      const spellings = [brand, brand.toUpperCase(), brand.toLowerCase()];
      const models = await Promise.all(spellings.map((same) => created({ brand: same })));
      expect(new Set(models.map((model) => model.brand)).size).toBe(1);
    }
  });
});

describe('PATCH /admin/products/{id}', () => {
  it('changes only what is sent', async () => {
    const product = await created();
    await cacheFacets();
    const res = await patch(product.id, { colorway: 'Green Glow', releaseDate: null });
    expect(await bodyOf(res, 'patch', '/admin/products/{productId}')).toEqual({
      ...product,
      colorway: 'Green Glow',
      releaseDate: null,
    });
    expect(await facetsAreCached()).toBe(false);
    expect((await auditOf(product.id)).at(-1)).toEqual({
      action: 'product.update',
      actorId: admin.id,
      data: { fields: ['colorway', 'releaseDate'] },
    });
  });

  it('keeps SKUs apart, also from two changes at once', async () => {
    const [a, b] = [await created(), await created()];
    expect(await errorOf(await patch(a.id, { sku: b.sku.toLowerCase() }))).toBe('409 sku_taken');
    // Its own SKU written another way is no conflict.
    expect((await patch(a.id, { sku: a.sku.toLowerCase() })).status).toBe(200);
    const sku = newSku();
    const answers = await Promise.all([patch(a.id, { sku }), patch(b.id, { sku })]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it('answers 400 to nothing and 404 for a model there is not', async () => {
    const { id } = await created();
    expect(await errorOf(await patch(id, {}))).toBe('400 validation_failed');
    for (const missing of [crypto.randomUUID(), 'x']) {
      expect(await errorOf(await patch(missing, { model: 'X' }))).toBe('404 not_found');
    }
  });

  it('has no way to delete a model', async () => {
    const { id } = await created();
    expect((await apiJson(`/admin/products/${id}`, undefined, { ...admin, method: 'DELETE' })).status).toBe(
      404,
    );
  });
});

describe('an archived model', () => {
  it('cannot be chosen for selling, but its listings and drafts stay', async () => {
    const product = await created();
    const draft = await createDraft(prisma, seller.id, { productId: product.id });
    const other = await createDraft(prisma, seller.id);
    const active = await createActiveListing(prisma, seller.id, { productId: product.id });
    expect(Product.parse(await (await patch(product.id, { isArchived: true })).json()).isArchived).toBe(true);

    const choose = apiJson('/listings', { productId: product.id }, seller);
    expect(await errorOf(await choose)).toBe('422 product_archived');
    const change = apiJson(
      `/listings/${other.id}`,
      { version: other.version, productId: product.id },
      { ...seller, method: 'PATCH' },
    );
    expect(await errorOf(await change)).toBe('400 validation_failed');
    for (const { id } of [draft, active.listing]) {
      const res = await get(`/listings/${id}`, seller.token);
      expect((await res.json<{ product: { id: string } }>()).product.id).toBe(product.id);
    }
    expect(await errorOf(await get(`/products/${product.id}`, seller.token))).toBe('404 not_found');
    const list = (token: string, more = '') => get(`/products?q=${product.sku}${more}`, token);
    const idsOf = async (res: Response) => ProductPage.parse(await res.json()).items.map(({ id }) => id);
    expect(await idsOf(await list(seller.token, '&includeArchived=true'))).toEqual([]);
    expect(await idsOf(await list(admin.token))).toEqual([]);
    expect(await idsOf(await list(admin.token, '&includeArchived=true'))).toEqual([product.id]);

    expect((await patch(product.id, { isArchived: false })).status).toBe(200);
    expect((await apiJson('/listings', { productId: product.id }, seller)).status).toBe(201);
  });
});

describe('a sold pair', () => {
  it('is called in the order and in the wallet as it was when it was bought', async () => {
    const buyer = await signedIn(prisma);
    const { orderIds, listingIds } = await paidPurchase(prisma, mockStripe(), buyer, [[seller, 2_500]]);
    const orderId = orderIds[0] ?? '';
    const { productId } = await system((tx) =>
      tx.listing.findUniqueOrThrow({ where: { id: listingIds[0] ?? '' }, select: { productId: true } }),
    );
    expect((await patch(productId, { brand: 'Adidas', model: 'Samba', colorway: 'Jiná' })).status).toBe(200);
    for (const [path, { token }] of [
      [`/orders/${orderId}`, buyer],
      [`/orders/${orderId}`, seller],
      [`/admin/orders/${orderId}`, admin],
    ] as const) {
      const { items } = Order.parse(await (await get(path, token)).json());
      expect(items.map(({ title }) => title)).toEqual(['Nike Dunk Low „Test“']);
    }
    const wallet = await get('/wallet/transactions', seller.token);
    const { items } = WalletTransactionsPage.parse(await wallet.json());
    expect(items.find((item) => item.orderId === orderId)?.title).toBe('Prodej · Nike Dunk Low');
  });
});

describe('PUT /admin/products/{id}/image', () => {
  const keyOf = ({ imageUrl }: Product) => decodeURIComponent(imageUrl?.split('/media/')[1] ?? '');
  const uploaded = async (id: string) =>
    Product.parse(
      await bodyOf(await upload(id, testJpeg({ exif: true })), 'put', '/admin/products/{productId}/image'),
    );
  const stored = async (id: string) => {
    const { objects } = await env.MEDIA.list({ prefix: `products/${id}/` });
    return objects.map(({ key }) => key);
  };

  it('shows the photo to everybody, without its metadata, and removes the one before', async () => {
    const { id } = await created();
    const first = keyOf(await uploaded(id));
    const res = await getMedia(first);
    expect(res.status).toBe(200);
    const bytes = new TextDecoder().decode(await res.arrayBuffer());
    for (const secret of EXIF_SECRETS) expect(bytes).not.toContain(secret);
    const second = keyOf(await uploaded(id));
    expect(second).not.toBe(first);
    await expect.poll(() => stored(id)).toEqual([second]);
  });

  it('keeps exactly the photo that is shown when two come at once', async () => {
    const { id } = await created();
    await Promise.all([uploaded(id), uploaded(id), uploaded(id)]);
    const shown = Product.parse(await (await get(`/products/${id}`, seller.token)).json());
    await expect.poll(() => stored(id)).toEqual([keyOf(shown)]);
  });

  it.each([
    ['something else than a JPEG', () => new TextEncoder().encode('<svg/>'), '415 unsupported_media_type'],
    ['a photo with a side over 1600 px', () => testJpeg({ width: 1601 }), '413 payload_too_large'],
    ['a photo over 2 MiB', () => testJpeg({ minBytes: 2 * 1024 * 1024 + 1 }), '413 payload_too_large'],
    ['a request over the limit', () => testJpeg({ minBytes: MAX_UPLOAD_BYTES + 1 }), '413 payload_too_large'],
  ])('refuses %s and stores nothing', async (_what, bytes, answer) => {
    const { id } = await created();
    expect(await errorOf(await upload(id, bytes()))).toBe(answer);
    expect(await stored(id)).toEqual([]);
  });

  it('answers 404 for a model there is not, before the photo is looked at', async () => {
    const id = crypto.randomUUID();
    expect(await errorOf(await upload(id, 'not a photo'))).toBe('404 not_found');
    expect(await stored(id)).toEqual([]);
  });
});
