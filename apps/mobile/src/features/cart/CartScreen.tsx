import { ERROR_MESSAGES_CS, type CheckoutQuote } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { isPayable } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GENERIC_ERROR_CS } from '../../api/client';
import { useAuthGate } from '../../auth/gate';
import { useRefetchOnFocus } from '../../navigation/useRefetchOnFocus';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { useCart, useCartItems, type CartItem } from '../../state/cart';
import { Banner } from '../../ui/Banner';
import { BottomBar } from '../../ui/BottomBar';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { ShoppingBagIcon } from '../../ui/icons';
import { OfflineBanner } from '../../ui/OfflineBanner';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { useToast } from '../../ui/Toast';
import { CartItemRow } from './CartItemRow';
import { CartTotals } from './CartTotals';
import { cartView, quotedPrices } from './cart-view';
import { CART_TAB } from './useAddToCart';
import { useQuote } from './useQuote';

const ROW_HEIGHT = 96;

function Frame({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  const colors = useColors();
  return (
    <SafeAreaView testID="cart-screen" edges={['top']} style={{ flex: 1, backgroundColor: colors.bg.canvas }}>
      <OfflineBanner />
      <View style={{ paddingHorizontal: layout.gutter, paddingVertical: spacing[3] }}>
        <Text variant="title1" accessibilityRole="header">
          Košík
        </Text>
      </View>
      {children}
      {footer}
    </SafeAreaView>
  );
}

/** A removed pair can be put back where it was. */
function useRemove(items: readonly CartItem[]): (item: CartItem) => void {
  const toast = useToast();
  const { add, remove } = useCart.getState();
  return (item) => {
    const place = items.indexOf(item);
    const fail = () => {
      toast(GENERIC_ERROR_CS);
    };
    const undo = () => {
      add(item, place).catch(fail);
    };
    remove([item.listingId]).then(() => {
      toast('Odebráno', { label: 'Zpět', onPress: undo });
    }, fail);
  };
}

/** The sticky bar: the total only from an answer about exactly these pairs. */
function Footer({
  quote,
  isLoading,
  isFailed,
}: {
  quote: CheckoutQuote | null;
  isLoading: boolean;
  isFailed: boolean;
}) {
  const online = useOnline();
  const router = useRouter();
  const requireVerifiedUser = useAuthGate();
  const hasPairs = quote !== null && quote.groups.length > 0;
  const isTooMuch = quote !== null && !isPayable(quote.totalCzk);
  const proceed = () => {
    if (!quote || !requireVerifiedUser('buy', CART_TAB)) return;
    useCart
      .getState()
      .acceptPrices(quotedPrices(quote))
      .catch(() => undefined);
    router.push('/checkout/delivery');
  };
  return (
    <BottomBar
      testID="cart-footer"
      isAboveTabs
      primary={
        <Button
          testID="cart-proceed"
          label="Pokračovat k doručení"
          loading={online && isLoading}
          disabled={!online || !hasPairs || isTooMuch || isFailed}
          onPress={proceed}
        />
      }
    >
      {hasPairs ? <CartTotals quote={quote} /> : null}
      {isTooMuch ? (
        <Banner testID="cart-too-much" tone="warning" text={ERROR_MESSAGES_CS.payment_too_large} />
      ) : null}
      {online ? null : (
        <Text variant="footnote" tone="secondary" align="center">
          {OFFLINE_HINT}
        </Text>
      )}
    </BottomBar>
  );
}

function Cart({ items }: { items: readonly CartItem[] }) {
  const query = useQuote(items);
  const { refetch } = query;
  useRefetchOnFocus(refetch);
  const [isPulled, setPulled] = useState(false);
  const refresh = useCallback(async () => {
    setPulled(true);
    await refetch();
    setPulled(false);
  }, [refetch]);
  const remove = useRemove(items);
  const { groups, unavailable } = cartView(items, query.data);
  return (
    <Frame
      footer={
        <Footer
          quote={query.isPlaceholderData ? null : (query.data ?? null)}
          isLoading={query.isPending || query.isPlaceholderData}
          isFailed={query.isError}
        />
      }
    >
      <ScrollView
        testID="cart"
        refreshControl={<RefreshControl refreshing={isPulled} onRefresh={() => void refresh()} />}
        contentContainerStyle={{
          paddingHorizontal: layout.gutter,
          paddingBottom: spacing[6],
          gap: spacing[6],
        }}
      >
        {query.isError ? (
          <Banner testID="cart-unverified" tone="warning" text="Ceny se nepodařilo ověřit">
            <TextButton label="Zkusit znovu" onPress={() => void refresh()} />
          </Banner>
        ) : null}
        {groups.map(({ seller, rows }) => (
          <View key={seller.id} style={{ gap: spacing[2] }}>
            <Text variant="subhead" accessibilityRole="header">
              {`Prodává ${seller.name}`}
            </Text>
            {rows.map(({ isPriceChanged, ...item }) => (
              <CartItemRow
                key={item.listingId}
                item={item}
                isPriceChanged={isPriceChanged}
                onRemove={() => {
                  remove(items.find(({ listingId }) => listingId === item.listingId) ?? item);
                }}
              />
            ))}
          </View>
        ))}
        {unavailable.length > 0 ? (
          <View testID="cart-unavailable" style={{ gap: spacing[2] }}>
            {unavailable.map(({ item, reason }) => (
              <CartItemRow
                key={item.listingId}
                item={item}
                reason={reason}
                onRemove={() => {
                  remove(item);
                }}
              />
            ))}
          </View>
        ) : null}
      </ScrollView>
    </Frame>
  );
}

/** K1 Košík (design.md § 6.5): on the device, checked with the server every time it is opened. */
export function CartScreen() {
  const router = useRouter();
  const items = useCartItems();
  if (items === null) {
    return (
      <Frame>
        <Skeleton testID="cart-loading">
          <View style={{ paddingHorizontal: layout.gutter, gap: spacing[2] }}>
            <SkeletonBlock height={ROW_HEIGHT} rounded="lg" />
            <SkeletonBlock height={ROW_HEIGHT} rounded="lg" />
          </View>
        </Skeleton>
      </Frame>
    );
  }
  if (items.length === 0) {
    return (
      <Frame>
        <EmptyState
          testID="cart-empty"
          icon={ShoppingBagIcon}
          title="Košík je prázdný"
          action={{
            label: 'Procházet katalog',
            onPress: () => {
              router.navigate('/');
            },
          }}
        />
      </Frame>
    );
  }
  return <Cart items={items} />;
}
