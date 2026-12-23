import { CART_MAX } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { GENERIC_ERROR_CS } from '../../api/client';
import { useCart, type AddResult, type CartItem } from '../../state/cart';
import { useToast } from '../../ui/Toast';

export const CART_TAB = '/cart';

/** Puts a pair into the cart; a full cart or a full device is said in a toast. Null when nothing was added. */
export function useAddToCart(): (item: CartItem) => Promise<Exclude<AddResult, 'full'> | null> {
  const toast = useToast();
  const add = useCart((state) => state.add);
  return async (item) => {
    try {
      const result = await add(item);
      if (result !== 'full') return result;
      toast(`V košíku může být nejvýš ${CART_MAX} párů.`);
    } catch {
      toast(GENERIC_ERROR_CS);
    }
    return null;
  };
}

/** The cart is a tab: whatever is open above the tabs closes. */
export function useOpenCart(): () => void {
  const router = useRouter();
  return () => {
    router.dismissTo(CART_TAB);
  };
}
