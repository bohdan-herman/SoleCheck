import type { QueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { forgetPushChoices, takePushToken, unregisterDevice } from '../push/notifications';
import { forgetDevice } from '../realtime/device';
import { useCart } from './cart';
import { useCatalogStore } from './catalog';
import { useCheckout } from './checkout';
import { useOutbox } from './outbox';
import { useSavedFilters } from './saved-filters';

/**
 * Everything the deleted account has left on this device: server data, the
 * cart, saved filters, unsent messages, an unfinished purchase, photos and
 * what notifications need. The token goes separately, before all this. How the
 * app looks (theme, sizes) is about the device and stays. Goes on when one
 * part fails, because the rest is still worth erasing.
 */
export async function wipeDevice(client: QueryClient): Promise<void> {
  await client.cancelQueries();
  client.clear();
  useCheckout.getState().reset();
  useOutbox.setState(useOutbox.getInitialState(), true);
  useCatalogStore.setState(useCatalogStore.getInitialState(), true);
  await Promise.allSettled([
    useCart.getState().clear(),
    useSavedFilters.getState().clear(),
    takePushToken(),
    unregisterDevice(),
    forgetPushChoices(),
    forgetDevice(),
    Image.clearMemoryCache(),
    Image.clearDiskCache(),
  ]);
}
