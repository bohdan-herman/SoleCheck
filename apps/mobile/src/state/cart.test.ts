import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CART_MAX } from '@solecheck/domain';
import { cartItem, resetCart } from '../test/cart';
import { useCart } from './cart';

const cart = () => useCart.getState();
const ids = () => cart().items?.map(({ listingId }) => listingId);
/** The app after a restart: memory is gone, the device's storage is not. */
const restart = async () => {
  useCart.setState({ items: null });
  await cart().load();
};

beforeEach(resetCart);

describe('the cart (design.md K1)', () => {
  it('survives a restart in the order the pairs were added', async () => {
    await cart().add(cartItem(2));
    await cart().add(cartItem(1));
    await restart();
    expect(cart().items).toEqual([cartItem(2), cartItem(1)]);
  });

  it('loses nothing when several taps come at once, before it is even read', async () => {
    await cart().add(cartItem(1));
    useCart.setState({ items: null });
    const results = await Promise.all([2, 3, 2, 4].map((n) => cart().add(cartItem(n))));
    expect(results).toEqual(['added', 'added', 'duplicate', 'added']);
    await restart();
    expect(ids()).toEqual([1, 2, 3, 4].map((n) => cartItem(n).listingId));
  });

  it('holds twenty pairs at most', async () => {
    for (let n = 1; n <= CART_MAX; n += 1) expect(await cart().add(cartItem(n))).toBe('added');
    expect(await cart().add(cartItem(CART_MAX + 1))).toBe('full');
    expect(cart().items).toHaveLength(CART_MAX);
  });

  it('puts a removed pair back in its place', async () => {
    for (const n of [1, 2, 3]) await cart().add(cartItem(n));
    await cart().remove([cartItem(2).listingId]);
    expect(ids()).toHaveLength(2);
    await cart().add(cartItem(2), 1);
    await restart();
    expect(ids()).toEqual([1, 2, 3].map((n) => cartItem(n).listingId));
  });

  it('leaves out what this version cannot read and keeps the rest', async () => {
    await AsyncStorage.setItem('cart.v1', JSON.stringify([{ listingId: 'x' }, cartItem(1)]));
    await restart();
    expect(cart().items).toEqual([cartItem(1)]);
    await AsyncStorage.setItem('cart.v1', '[{"listingId":');
    await restart();
    expect(cart().items).toEqual([]);
  });

  it('does not pretend when the device refuses, and works again afterwards', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    await expect(cart().add(cartItem(1))).rejects.toThrow('disk full');
    expect(cart().items).toBeNull();
    expect(await cart().add(cartItem(1))).toBe('added');
  });

  it('remembers the prices the buyer has accepted', async () => {
    await cart().add(cartItem(1));
    await cart().add(cartItem(2));
    await cart().acceptPrices(new Map([[cartItem(1).listingId, 6100]]));
    await restart();
    expect(cart().items?.map(({ priceCzk }) => priceCzk)).toEqual([6100, 5890]);
  });
});
