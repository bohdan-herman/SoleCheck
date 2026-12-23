import type { Recipient } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { formatCzk, formatPhone } from '@solecheck/domain';
import { Redirect } from 'expo-router';
import { View } from 'react-native';
import { useHardwareBack } from '../../navigation/useHardwareBack';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { useCartItems } from '../../state/cart';
import { useCheckout } from '../../state/checkout';
import { Banner } from '../../ui/Banner';
import { BottomBar } from '../../ui/BottomBar';
import { Button } from '../../ui/Button';
import { ErrorState } from '../../ui/EmptyState';
import { LockIcon } from '../../ui/icons';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { useQuote } from '../cart/useQuote';
import { Thumb } from '../sell/Thumb';
import { CARRIERS } from './carriers';
import { CheckoutFrame } from './CheckoutFrame';
import { ReservationTimer } from './ReservationTimer';
import { summaryOfOrders, summaryOfQuote, type Summary, type SummaryGroup } from './summary';
import { usePayment } from './usePayment';

const BLOCK_HEIGHT = 96;

function Group({ group }: { group: SummaryGroup }) {
  return (
    <View style={{ gap: spacing[2] }}>
      {group.pairs.map(({ id, title, size, thumbUrl }) => (
        <View key={id} accessible style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
          <Thumb uri={thumbUrl} />
          <View style={{ flex: 1 }}>
            <Text variant="callout">{title}</Text>
            {size === null ? null : (
              <Text variant="footnote" tone="secondary">
                {size}
              </Text>
            )}
          </View>
        </View>
      ))}
      <Text variant="subhead">{group.text}</Text>
    </View>
  );
}

type DeliveryProps = {
  carrier: string;
  pointLabel: string;
  recipient: Recipient;
  onChange: (() => void) | null;
};

function Delivery({ carrier, pointLabel, recipient, onChange }: DeliveryProps) {
  return (
    <View testID="payment-delivery" style={{ gap: spacing[1] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="title3" accessibilityRole="header">
          Doručení
        </Text>
        {onChange === null ? null : (
          <TextButton
            testID="change-delivery"
            label="Změnit"
            spokenLabel="Změnit doručení"
            onPress={onChange}
          />
        )}
      </View>
      <Text variant="callout">{carrier}</Text>
      <Text variant="callout">{pointLabel}</Text>
      <Text variant="callout" tone="secondary">
        {[recipient.name, formatPhone(recipient.phone), recipient.email].join('\n')}
      </Text>
    </View>
  );
}

/** What is being bought: from the cart until the payment starts, from its orders after that. */
function useSummary(): { summary: Summary | null; error: unknown; retry: () => void } {
  const reservation = useCheckout((state) => state.reservation);
  const query = useQuote(useCartItems() ?? []);
  const quote = query.isPlaceholderData ? undefined : query.data;
  const retry = () => void query.refetch();
  if (reservation) return { summary: summaryOfOrders(reservation.checkout), error: null, retry };
  return { summary: quote ? summaryOfQuote(quote) : null, error: quote ? null : query.error, retry };
}

/** K4 Souhrn a platba (design.md § 6.5, N1): closing the sheet of Stripe keeps the pairs until the time is up. */
export function PaymentScreen() {
  const colors = useColors();
  const online = useOnline();
  const { method, point, recipient, reservation } = useCheckout();
  const { summary, error, retry } = useSummary();
  const { phase, notice, pay, cancel, expire, leave } = usePayment();
  // As «‹»; the swipe of iOS is off during a payment (app/checkout/_layout.tsx).
  useHardwareBack(leave);
  // Also after the app was restarted: nothing of the delivery is kept on the device.
  if (method === null || point === null || recipient === null) return <Redirect href="/cart" />;
  if (summary?.listingIds.length === 0) return <Redirect href="/cart" />;
  const total = summary ? formatCzk(summary.totalCzk) : '';
  return (
    <CheckoutFrame
      testID="payment-screen"
      title="Souhrn a platba"
      step={2}
      onBack={leave}
      footer={
        <BottomBar
          primary={
            <Button
              testID="pay"
              variant="accent"
              label={`Zaplatit ${total}`.trim()}
              loading={phase === 'paying'}
              disabled={!online || !summary || phase === 'cancelling'}
              onPress={() => {
                if (summary) void pay(summary);
              }}
            />
          }
        >
          {reservation ? (
            <ReservationTimer
              deadline={reservation.deadline}
              isPaused={phase !== 'idle'}
              onEnd={() => void expire()}
            />
          ) : null}
          {notice ? <Banner testID="payment-error" tone="danger" {...notice} /> : null}
          {online ? null : (
            <Text variant="footnote" tone="secondary" align="center">
              {OFFLINE_HINT}
            </Text>
          )}
          {reservation ? (
            <View style={{ alignItems: 'center' }}>
              <TextButton
                testID="cancel-payment"
                label="Zrušit platbu"
                disabled={!online || phase !== 'idle'}
                onPress={() => void cancel()}
              />
            </View>
          ) : null}
        </BottomBar>
      }
    >
      {summary ? (
        <View testID="payment-summary" style={{ gap: spacing[6] }}>
          {summary.groups.map((group) => (
            <Group key={group.key} group={group} />
          ))}
        </View>
      ) : error ? (
        <ErrorState testID="summary-error" error={error} onRetry={retry} />
      ) : (
        <Skeleton testID="summary-loading">
          <SkeletonBlock height={BLOCK_HEIGHT} rounded="lg" />
        </Skeleton>
      )}
      <Delivery
        carrier={CARRIERS[method].name}
        pointLabel={point.pointLabel}
        recipient={recipient}
        // What is reserved is written in the orders already.
        onChange={reservation || phase !== 'idle' ? null : leave}
      />
      {summary ? (
        <View accessible style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text variant="title3">Celkem</Text>
          <Text testID="payment-total" variant="price">
            {total}
          </Text>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: spacing[2] }}>
        <LockIcon size={layout.iconSize.sm} strokeWidth={layout.iconStroke} color={colors.text.secondary} />
        <View style={{ flex: 1 }}>
          <Text variant="footnote" tone="secondary">
            Platba kartou přes Stripe. Údaje o kartě SoleCheck neukládá.
          </Text>
        </View>
      </View>
    </CheckoutFrame>
  );
}
