import type { WalletTransaction, WalletTransactionKind } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { formatCzkChange, formatDay } from '@solecheck/domain';
import { Pressable, View } from 'react-native';
import { Badge } from '../../ui/Badge';
import { ArrowDownLeftIcon, ArrowUpRightIcon, PencilIcon, UndoIcon, type LucideIcon } from '../../ui/icons';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { PAYOUT_STATUS } from './status';

/** design.md § 11.3. */
const KINDS: Readonly<Record<WalletTransactionKind, { label: string; icon: LucideIcon }>> = {
  sale_paid: { label: 'Prodej zaplacen (čeká na převzetí)', icon: ArrowDownLeftIcon },
  sale_released: { label: 'Peníze uvolněny', icon: ArrowDownLeftIcon },
  sale_refunded: { label: 'Objednávka zrušena', icon: ArrowDownLeftIcon },
  payout_requested: { label: 'Žádost o výplatu', icon: ArrowUpRightIcon },
  payout_rejected: { label: 'Výplata zamítnuta, peníze vráceny', icon: UndoIcon },
  payout_paid: { label: 'Vyplaceno na účet', icon: ArrowUpRightIcon },
  adjustment: { label: 'Úprava zůstatku', icon: PencilIcon },
};

/** One line of «Pohyby» (U7); a sale leads to its detail. */
export function MovementRow({
  movement,
  onOpenOrder,
}: {
  movement: WalletTransaction;
  onOpenOrder: (orderId: string) => void;
}) {
  const colors = useColors();
  const { id, kind, title, amountCzk, orderId, payoutStatus, createdAt } = movement;
  const { label, icon: Icon } = KINDS[kind];
  const facts = `${label} · ${formatDay(new Date(createdAt), new Date())}`;
  const amount = formatCzkChange(amountCzk);
  // The other movements of a payout say by themselves how it has ended.
  const status = kind === 'payout_requested' && payoutStatus ? PAYOUT_STATUS[payoutStatus] : null;
  return (
    <Pressable
      testID={`movement-${id}`}
      disabled={!orderId}
      accessible
      accessibilityRole={orderId ? 'button' : 'text'}
      accessibilityLabel={[title, facts, status?.label, amount].filter(Boolean).join(', ')}
      onPress={() => {
        if (orderId) onOpenOrder(orderId);
      }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[3],
        padding: spacing[3],
        borderRadius: radius.lg,
        backgroundColor: pressed ? colors.bg.controlPressed : colors.bg.raised,
      })}
    >
      <Icon size={layout.iconSize.md} strokeWidth={layout.iconStroke} color={colors.text.secondary} />
      <View style={{ flex: 1, gap: spacing[1] }}>
        <Text variant="bodyStrong" numberOfLines={2}>
          {title ?? label}
        </Text>
        <Text variant="footnote" tone="secondary">
          {facts}
        </Text>
        {status ? <Badge {...status} /> : null}
      </View>
      <Text variant="price">{amount}</Text>
    </Pressable>
  );
}
