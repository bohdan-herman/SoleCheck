import type { AdminPayout, PayoutStatus } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { formatCzk, formatDay } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { EmptyState } from '../../ui/EmptyState';
import { Feed } from '../../ui/Feed';
import { CircleCheckIcon } from '../../ui/icons';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { TitledScreen } from '../../ui/TitledScreen';
import { masked } from '../wallet/status';
import { usePayouts } from './usePayouts';

const TABS: readonly { value: PayoutStatus; label: string }[] = [
  { value: 'requested', label: 'Ke schválení' },
  { value: 'approved', label: 'Schválené' },
  { value: 'paid', label: 'Vyplacené' },
  { value: 'rejected', label: 'Zamítnuté' },
];

function PayoutRow({ payout, onPress }: { payout: AdminPayout; onPress: () => void }) {
  const colors = useColors();
  const { id, user, amountCzk, ibanLast4, createdAt } = payout;
  const amount = formatCzk(amountCzk);
  const facts = `${masked(ibanLast4)} · ${formatDay(new Date(createdAt), new Date())}`;
  return (
    <Pressable
      testID={`payout-${id}`}
      accessibilityRole="button"
      accessibilityLabel={[user.name, amount, facts].join(', ')}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[3],
        padding: spacing[3],
        borderRadius: radius.lg,
        backgroundColor: pressed ? colors.bg.controlPressed : colors.bg.raised,
      })}
    >
      <View style={{ flex: 1, gap: spacing[1] }}>
        <Text variant="bodyStrong">{user.name}</Text>
        <Text variant="footnote" tone="secondary">
          {facts}
        </Text>
      </View>
      <Text variant="price">{amount}</Text>
    </Pressable>
  );
}

function Payouts({ status }: { status: PayoutStatus }) {
  const router = useRouter();
  const { query, payouts } = usePayouts(status);
  return (
    <Feed
      query={query}
      items={payouts}
      empty={<EmptyState testID="payouts-empty" icon={CircleCheckIcon} title="Žádné výplaty" />}
      renderItem={(payout) => (
        <PayoutRow
          payout={payout}
          onPress={() => {
            router.push({ pathname: '/admin/payouts/[payoutId]', params: { payoutId: payout.id } });
          }}
        />
      )}
    />
  );
}

/** AD9 Výplaty (design.md § 6.7). */
export function PayoutsScreen() {
  const [status, setStatus] = useState<PayoutStatus>('requested');
  return (
    <TitledScreen title="Výplaty" testID="admin-payouts-screen">
      <View style={{ paddingHorizontal: layout.gutter, paddingTop: spacing[3] }}>
        <SegmentedControl options={TABS} value={status} onChange={setStatus} label="Stav výplat" />
      </View>
      <Payouts key={status} status={status} />
    </TitledScreen>
  );
}
