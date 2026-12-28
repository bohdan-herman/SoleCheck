import { spacing } from '@solecheck/design/tokens';
import { useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { ApiError } from '../../api/client';
import { useHardwareBack } from '../../navigation/useHardwareBack';
import { useCart } from '../../state/cart';
import { useCheckout } from '../../state/checkout';
import { Button } from '../../ui/Button';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { FormScreen } from '../../ui/FormScreen';
import { CircleAlertIcon, CircleCheckIcon, ClockIcon } from '../../ui/icons';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { CART_TAB } from '../cart/useAddToCart';
import { ordersChanged } from '../orders/cache';
import { usePaymentStatus } from './usePaymentStatus';

function useLeave() {
  const router = useRouter();
  return {
    toCatalogue: () => {
      router.dismissTo('/');
    },
    toCart: () => {
      router.dismissTo(CART_TAB);
    },
    /** The one order, or all of them; «‹» leads on to the account, not back to the payment. */
    toOrders: (orderId?: string) => {
      router.dismissTo('/account');
      if (orderId === undefined) router.push('/account/orders');
      else router.push({ pathname: '/account/orders/[id]', params: { id: orderId } });
    },
  };
}

function Paid() {
  const { toCatalogue, toOrders } = useLeave();
  const client = useQueryClient();
  const [{ orders, listingIds }] = useState(
    () => useCheckout.getState().result ?? { orders: [], listingIds: [] },
  );
  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    // If the device cannot write, K1 shows them as sold and they can be removed by hand.
    useCart
      .getState()
      .remove(listingIds)
      .catch(() => undefined);
    // They are sold now, also on their detail, and there are new orders.
    ordersChanged(client);
  }, [listingIds, client]);
  return (
    <View testID="result-paid" style={{ gap: spacing[6] }}>
      <EmptyState
        icon={CircleCheckIcon}
        tone="success"
        title="Zaplaceno. Děkujeme!"
        text="Prodejce pár odešle na výdejní místo. Stav sledujte v Moje nákupy."
      />
      {orders.length > 0 ? (
        <View style={{ gap: spacing[1] }}>
          {orders.map(({ id, displayNumber, sellerName }) => (
            <Text key={id} align="center">
              {`${displayNumber} · prodejce ${sellerName}`}
            </Text>
          ))}
        </View>
      ) : null}
      <Button
        testID="show-orders"
        label={orders.length === 1 ? 'Zobrazit objednávku' : 'Moje nákupy'}
        onPress={() => {
          toOrders(orders.length === 1 ? orders[0]?.id : undefined);
        }}
      />
      <View style={{ alignItems: 'center' }}>
        <TextButton testID="keep-shopping" label="Pokračovat v nákupu" onPress={toCatalogue} />
      </View>
    </View>
  );
}

function Late() {
  const { toOrders } = useLeave();
  return (
    <EmptyState
      testID="result-late"
      icon={ClockIcon}
      title="Platbu ještě ověřujeme."
      text="Jakmile ji banka potvrdí, objednávka se objeví v Moje nákupy."
      action={{
        label: 'Moje nákupy',
        onPress: () => {
          toOrders();
        },
      }}
    />
  );
}

function Verifying() {
  const colors = useColors();
  return (
    <View
      testID="result-verifying"
      accessibilityLiveRegion="polite"
      style={{ alignItems: 'center', gap: spacing[4], paddingVertical: spacing[10] }}
    >
      <ActivityIndicator size="large" color={colors.text.primary} />
      <Text variant="title2" align="center">
        Ověřujeme platbu…
      </Text>
    </View>
  );
}

function Ended({ isRefunded }: { isRefunded: boolean }) {
  const { toCart } = useLeave();
  return (
    <EmptyState
      testID={isRefunded ? 'result-refunded' : 'result-canceled'}
      icon={CircleAlertIcon}
      tone="warning"
      title={isRefunded ? 'Objednávka byla zrušena' : 'Platba byla zrušena'}
      text={isRefunded ? 'Peníze vrátíme na kartu.' : 'Nic jsme vám nestrhli.'}
      action={{ label: 'Zpět do košíku', onPress: toCart }}
    />
  );
}

/** K5 Výsledek platby (design.md § 6.5): what the server knows, never what the sheet of Stripe has said. */
export function ResultScreen({ paymentId }: { paymentId: string }) {
  const { status, error, refetch, isLate } = usePaymentStatus(paymentId);
  const { toCatalogue } = useLeave();
  // There is nothing to go back to: the payment is behind.
  useHardwareBack(toCatalogue);
  // An order of several may have been cancelled since: the others are still bought.
  const isPaid = status === 'succeeded' || status === 'partially_refunded';
  return (
    <FormScreen testID="payment-result">
      {isPaid ? (
        <Paid />
      ) : status === 'refunded' || status === 'canceled' ? (
        <Ended isRefunded={status === 'refunded'} />
      ) : error instanceof ApiError && error.status === 404 ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLate ? (
        <Late />
      ) : (
        <Verifying />
      )}
    </FormScreen>
  );
}
