import AsyncStorage from '@react-native-async-storage/async-storage';
import { ListingCondition } from '@solecheck/contracts';
import { CART_MAX } from '@solecheck/domain';
import { useEffect } from 'react';
import { z } from 'zod';
import { create } from 'zustand';

const STORAGE_KEY = 'cart.v1';

/**
 * A pair as it was when it went into the cart: what everybody sees in the
 * catalogue and nothing about the buyer. The server has the last word on every
 * price (`POST /checkout/quote`); this is for the rows until it answers.
 */
const CartItemSchema = z.object({
  listingId: z.uuid(),
  title: z.string(),
  sizeEu: z.number(),
  /** Not known when the pair comes from a chat. */
  condition: ListingCondition.nullable(),
  aiConditionScore: z.number().int().nullable(),
  /** The price the buyer has seen last. */
  priceCzk: z.number().int(),
  thumbUrl: z.string().nullable(),
  seller: z.object({ id: z.uuid(), name: z.string() }),
});
export type CartItem = z.infer<typeof CartItemSchema>;

/** What the device holds; an entry this version cannot read is left out rather than losing the rest. */
async function read(): Promise<CartItem[]> {
  const stored = await AsyncStorage.getItem(STORAGE_KEY);
  if (stored === null) return [];
  let json: unknown;
  try {
    json = JSON.parse(stored);
  } catch {
    // A write cut off half-way: nothing in it can be recovered.
    return [];
  }
  return (Array.isArray(json) ? json : []).flatMap((entry) => {
    const parsed = CartItemSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

export type AddResult = 'added' | 'duplicate' | 'full';

type CartState = {
  /** In the order they were added; null until read from the device. */
  items: readonly CartItem[] | null;
  load: () => Promise<void>;
  /** `index` puts a removed pair back in its place. */
  add: (item: CartItem, index?: number) => Promise<AddResult>;
  remove: (listingIds: readonly string[]) => Promise<void>;
  clear: () => Promise<void>;
  /** The buyer has seen the current prices and goes on with them. */
  acceptPrices: (prices: ReadonlyMap<string, number>) => Promise<void>;
};

/** The cart: on this device only, for guests as well (design.md N3). */
export const useCart = create<CartState>()((set, get) => {
  let last: Promise<unknown> = Promise.resolve();
  /** One change after another: two quick taps must not write over each other. */
  function change<T>(work: (items: readonly CartItem[]) => { items: readonly CartItem[]; result: T }) {
    const next = last.then(async () => {
      const before = get().items ?? (await read());
      const { items, result } = work(before);
      if (items !== before) await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items));
      set({ items });
      return result;
    });
    // A failed write is reported to its caller and must not stop the ones after it.
    last = next.catch(() => undefined);
    return next;
  }
  return {
    items: null,
    load: () => change((items) => ({ items, result: undefined })),
    add: (item, index) =>
      change<AddResult>((items) => {
        if (items.some(({ listingId }) => listingId === item.listingId))
          return { items, result: 'duplicate' };
        if (items.length >= CART_MAX) return { items, result: 'full' };
        return { items: items.toSpliced(index ?? items.length, 0, item), result: 'added' };
      }),
    remove: (listingIds) =>
      change((items) => ({
        items: items.filter(({ listingId }) => !listingIds.includes(listingId)),
        result: undefined,
      })),
    clear: () => {
      // After whatever is being written, or that would come back.
      const next = last.then(async () => {
        set({ items: [] });
        await AsyncStorage.removeItem(STORAGE_KEY);
      });
      last = next.catch(() => undefined);
      return next;
    },
    acceptPrices: (prices) =>
      change((items) => ({
        items: items.map((item) => ({ ...item, priceCzk: prices.get(item.listingId) ?? item.priceCzk })),
        result: undefined,
      })),
  };
});

/** The pairs in the cart; null while the device is being asked. */
export function useCartItems(): readonly CartItem[] | null {
  const items = useCart((state) => state.items);
  const load = useCart((state) => state.load);
  useEffect(() => {
    // Unreadable storage looks like an empty cart; adding a pair would then report the failure.
    if (items === null) load().catch(() => undefined);
  }, [items, load]);
  return items;
}
