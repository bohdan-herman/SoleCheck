import AsyncStorage from '@react-native-async-storage/async-storage';
import type { CheckoutQuote, ListingCard, UnavailableReason } from '@solecheck/contracts';
import { groupBySeller } from '@solecheck/domain';
import { useCart, type CartItem } from '../state/cart';
import { listingCard } from './listings';

const SHIPPING = 100;
const sellerId = (n: number) => `0193f0a0-0000-7000-8003-${String(n).padStart(12, '0')}`;
export const TOMAS = { id: sellerId(1), name: 'Tomáš' };
export const EVA = { id: sellerId(2), name: 'Eva' };

/** The n-th pair of `listingCard`, as the cart remembers it. */
export function cartItem(n: number, overrides: Partial<CartItem> = {}): CartItem {
  const { id, product, thumbUrl } = listingCard(n);
  return {
    listingId: id,
    title: `${product.brand} ${product.model} „${product.colorway}“`,
    sizeEu: 43,
    condition: 'used',
    aiConditionScore: 9,
    priceCzk: 5890,
    thumbUrl,
    seller: TOMAS,
    ...overrides,
  };
}

/** What the server answers about `items`, unless a pair is in `unavailable` or has a price of its own. */
export function quoteOf(
  items: readonly CartItem[],
  {
    unavailable = {},
    prices = {},
  }: { unavailable?: Record<string, UnavailableReason>; prices?: Record<string, number> } = {},
): CheckoutQuote {
  const available = items
    .filter(({ listingId }) => !(listingId in unavailable))
    .map((item) => ({
      ...item,
      sellerId: item.seller.id,
      priceCzk: prices[item.listingId] ?? item.priceCzk,
    }));
  const { groups, ...totals } = groupBySeller(available, SHIPPING);
  const card = ({ listingId, priceCzk }: CartItem): ListingCard =>
    listingCard(1, { id: listingId, priceCzk });
  return {
    groups: groups.map(({ sellerId: id, pairs, ...sums }) => ({
      seller: { id, name: pairs[0]?.seller.name ?? '', memberSinceYear: 2026 },
      listings: pairs.map(card),
      ...sums,
    })),
    unavailable: items.flatMap(({ listingId }) => {
      const reason = unavailable[listingId];
      return reason === undefined ? [] : [{ listingId, reason }];
    }),
    ...totals,
  };
}

/** An empty device; as after a restart, the cart has yet to be read. */
export async function resetCart(): Promise<void> {
  await AsyncStorage.clear();
  useCart.setState({ items: null });
}
