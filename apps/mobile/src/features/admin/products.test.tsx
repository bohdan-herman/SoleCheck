import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Product } from '@solecheck/contracts';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { saveToken } from '../../auth/token-store';
import { preparePhoto } from '../../media/compress';
import { apiError, installFetch, type FetchMock } from '../../test/api';
import { product, productId, productsServer } from '../../test/products';
import { pressMenu, spyOnMenu } from '../../test/selling';
import { FakeSocket } from '../../test/socket';
import { formOf, inputOf, patchOf } from './product-form';

const PICKED = { uri: 'file:///picked.heic', width: 3000, height: 2000 };
jest.mock('../../media/capture', () => ({
  capturePhoto: jest.fn(() => Promise.resolve({ kind: 'picked', photo: PICKED })),
}));
jest.mock('../../media/compress', () => ({ preparePhoto: jest.fn() }));

/** AD7 and AD8 through the real routes. */
let fetchMock: FetchMock;
let menu: ReturnType<typeof spyOnMenu>;

beforeEach(async () => {
  jest.clearAllMocks();
  resetMock();
  FakeSocket.install();
  fetchMock = installFetch();
  menu = spyOnMenu();
  jest.mocked(preparePhoto).mockResolvedValue({ uri: 'file:///full.jpg', full: 'AQID', thumb: 'AQID' });
  await saveToken('token-1');
});
afterEach(async () => {
  await act(() => Promise.resolve());
  fetchMock.mockReset();
});

const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
const type = (testID: string, text: string) => fireEvent.changeText(screen.getByTestId(testID), text);
const shows = (testID: string) =>
  waitFor(() => {
    expect(screen.getByTestId(testID)).toBeOnTheScreen();
  });
const row = (n: number) => `product-${productId(n)}`;
const detail = `/admin/products/${productId(1)}`;

async function open(url: string, products: Product[], first: string) {
  const api = productsServer(fetchMock, products);
  const app = await renderRouter('./app', { initialUrl: url });
  await shows(first);
  return { ...api, app };
}
const openForm = (overrides: Partial<Product> = {}) => open(detail, [product(1, overrides)], 'product-form');

/** Everything a new model must have. */
async function fillIn() {
  await shows('brand-Nike');
  await press('brand-Nike');
  await type('model', 'Dunk Low');
  await type('colorway', ' Panda ');
  await fireEvent.press(screen.getByLabelText('Černá'));
  await press('choice-lifestyle');
  await press('choice-unisex');
  await type('sku', 'DD1391-100');
}
async function choosePhoto() {
  await press('slot-side');
  await act(async () => {
    pressMenu(menu, 'Vybrat z galerie');
    await Promise.resolve();
  });
}
const saved = (writes: readonly unknown[], count: number) =>
  waitFor(() => {
    expect(writes).toHaveLength(count);
  });
const INPUT = {
  brand: 'Nike',
  model: 'Dunk Low',
  colorway: 'Panda',
  primaryColor: 'black',
  category: 'lifestyle',
  gender: 'unisex',
  sku: 'DD1391-100',
  releaseDate: null,
};

describe('AD7', () => {
  it('leads from the administration to the models, with a search, a brand and the archive', async () => {
    const samba = product(2, { brand: 'Adidas', model: 'Samba', isArchived: true, releaseDate: null });
    const { searches, app } = await open('/admin', [product(1), samba], 'admin-products');
    await press('admin-products');
    await shows(row(1));
    expect(screen.getByTestId(row(1))).toHaveTextContent(
      /Nike Dunk Low · Panda.*DD1391-101 · 2021 · 3 inzeráty/,
    );
    expect(screen.queryByTestId(row(2))).toBeNull();
    await fireEvent(screen.getByTestId('show-archived'), 'valueChange', true);
    await shows(row(2));
    expect(screen.getByTestId(row(2))).toHaveTextContent(/Archiv/);
    await press('brand-Adidas');
    await type('product-search', 'nic takového');
    await shows('products-empty');
    expect(searches.at(-1)).toBe('?q=nic+takov%C3%A9ho&brand=Adidas&includeArchived=true');
    await press('add-product');
    await shows('product-form');
    expect(app.getPathname()).toBe('/admin/products/new');
  });
});

describe('AD8 for a new model', () => {
  it('is saved once everything is filled in, and has no archive yet', async () => {
    const { writes, app } = await open('/admin/products/new', [], 'product-form');
    expect(screen.getByTestId('save-product')).toBeDisabled();
    expect(screen.queryByTestId('archive')).toBeNull();
    await fillIn();
    await press('release-date');
    await fireEvent(screen.getByTestId('release-date-picker'), 'valueChange', {}, new Date(2021, 2, 10));
    expect(screen.getByTestId('release-date')).toHaveTextContent(/10\. 3\. 2021/);
    await press('save-product');
    await saved(writes, 1);
    expect(writes).toEqual([
      { request: 'POST /admin/products', body: { ...INPUT, releaseDate: '2021-03-10' } },
    ]);
    await waitFor(() => {
      expect(app.getPathname()).toBe('/admin/products');
    });
  });

  it('takes a brand nobody sells yet, and says what a SKU may be', async () => {
    const { writes } = await open('/admin/products/new', [], 'product-form');
    await fillIn();
    await press('brand-new');
    expect(screen.getByTestId('save-product')).toBeDisabled();
    await type('new-brand', 'Salomon');
    await type('sku', 'DD1391/100');
    expect(screen.getByText('3–30 znaků: písmena, číslice, mezera a pomlčka.')).toBeOnTheScreen();
    expect(screen.getByTestId('save-product')).toBeDisabled();
    await type('sku', 'DD1391 100');
    await press('save-product');
    await saved(writes, 1);
    expect(writes[0]?.body).toEqual({ ...INPUT, brand: 'Salomon', sku: 'DD1391 100' });
  });

  it('says next to the SKU that there is such a model', async () => {
    const { server } = await open('/admin/products/new', [], 'product-form');
    await fillIn();
    server.answer = () => apiError(409, 'sku_taken');
    await press('save-product');
    await waitFor(() => {
      expect(screen.getByText(/Model s tímto SKU už existuje/)).toBeOnTheScreen();
    });
    await type('sku', 'DD1391-101');
    expect(screen.queryByText(/Model s tímto SKU už existuje/)).toBeNull();
    expect(screen.getByTestId('save-product')).toBeEnabled();
  });

  it('sends its photo after the model', async () => {
    const { server, writes } = await open('/admin/products/new', [], 'product-form');
    await fillIn();
    await choosePhoto();
    await press('save-product');
    await saved(writes, 2);
    expect(writes.map(({ request }) => request)).toEqual([
      'POST /admin/products',
      `PUT /admin/products/${productId(9)}/image`,
    ]);
    expect(server.products).toHaveLength(1);
  });

  it('does not make the model twice when only its photo has failed', async () => {
    const { server, writes } = await open('/admin/products/new', [], 'product-form');
    await fillIn();
    await choosePhoto();
    const answers = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((input, init) =>
      (input as string).endsWith('/image')
        ? Promise.resolve(apiError(415, 'unsupported_media_type'))
        : (answers?.(input, init) ?? Promise.reject(new Error('no server'))),
    );
    await press('save-product');
    await shows('save-failed');
    expect(screen.getByText('Tento formát nepodporujeme, vyfoťte ji znovu')).toBeOnTheScreen();
    if (answers) fetchMock.mockImplementation(answers);
    await press('save-product');
    await saved(writes, 2);
    expect(writes.map(({ request }) => request.split(' ')[0])).toEqual(['POST', 'PUT']);
    expect(server.products).toHaveLength(1);
  });

  it('is not saved without a photo that could not be read', async () => {
    jest.mocked(preparePhoto).mockRejectedValue(new Error('broken'));
    await open('/admin/products/new', [], 'product-form');
    await fillIn();
    await choosePhoto();
    await waitFor(() => {
      expect(screen.getByText('Fotku se nepodařilo zpracovat. Zkuste jinou.')).toBeOnTheScreen();
    });
    expect(screen.getByTestId('save-product')).toBeDisabled();
  });
});

describe('AD8 for a model there is', () => {
  it('sends only what has changed', async () => {
    const { writes } = await openForm({ brand: 'Reebok' });
    expect(screen.getByLabelText('Reebok')).toBeChecked();
    await type('colorway', 'Green Glow');
    await press('release-date-clear');
    await fireEvent(screen.getByTestId('archive'), 'valueChange', true);
    await press('save-product');
    await saved(writes, 1);
    expect(writes).toEqual([
      { request: `PATCH ${detail}`, body: { colorway: 'Green Glow', releaseDate: null, isArchived: true } },
    ]);
  });

  it('says that the model does not exist', async () => {
    await open(detail, [], 'product-gone');
    expect(screen.queryByTestId('product-form')).toBeNull();
  });
});

describe('the form', () => {
  it('has nothing to send when nothing differs', () => {
    const input = inputOf(formOf(product(1)));
    if (!input) throw new Error('a model from the server is complete');
    expect(patchOf(product(1), input, false)).toBeNull();
    expect(patchOf(product(1), { ...input, sku: 'X-1' }, true)).toEqual({ sku: 'X-1', isArchived: true });
    expect(inputOf(formOf(null))).toBeNull();
  });
});
