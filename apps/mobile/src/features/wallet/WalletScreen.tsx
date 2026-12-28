import type { Payout, Wallet } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { formatCzk, formatDay } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { useRefreshErrorToast } from '../../api/useRefreshErrorToast';
import { useRefetchOnFocus } from '../../navigation/useRefetchOnFocus';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { Feed } from '../../ui/Feed';
import { IconButton } from '../../ui/IconButton';
import { InfoIcon, WalletIcon, WifiOffIcon } from '../../ui/icons';
import { ListRow } from '../../ui/ListRow';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { TitledScreen } from '../../ui/TitledScreen';
import { MovementRow } from './MovementRow';
import { masked, PAYOUT_STATUS, payoutTitle } from './status';
import { belowMinimum, useMovements, useMyPayouts, usePayoutDetails, useWallet } from './useWallet';

function Balance({ wallet: { availableCzk, pendingCzk, payoutReservedCzk } }: { wallet: Wallet }) {
  const colors = useColors();
  const router = useRouter();
  return (
    <View
      testID="wallet-balance"
      style={{
        gap: spacing[1],
        padding: spacing[4],
        borderRadius: radius.lg,
        backgroundColor: colors.bg.inverse,
      }}
    >
      <View accessible>
        <Text variant="subhead" tone="inverse">
          K výplatě
        </Text>
        <Text variant="priceLarge" tone="inverse">
          {formatCzk(availableCzk)}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text variant="footnote" tone="inverse">
          {`Čeká na převzetí ${formatCzk(pendingCzk)}`}
        </Text>
        <IconButton
          testID="pending-info"
          icon={InfoIcon}
          label="Čeká na převzetí"
          color={colors.text.inverse}
          onPress={() => {
            router.push('/account/wallet/pending');
          }}
        />
      </View>
      {payoutReservedCzk > 0 ? (
        <Text variant="footnote" tone="inverse">
          {`Ve výplatě ${formatCzk(payoutReservedCzk)}`}
        </Text>
      ) : null}
    </View>
  );
}

/** Why no money can be asked for right now; null when it can. */
function obstacle({ availableCzk, payoutReservedCzk, payoutMinCzk }: Wallet): string | null {
  if (payoutReservedCzk > 0) return `Výplata ${formatCzk(payoutReservedCzk)} se zpracovává`;
  return availableCzk < payoutMinCzk ? belowMinimum(payoutMinCzk) : null;
}

function Withdraw({ wallet }: { wallet: Wallet }) {
  const router = useRouter();
  const online = useOnline();
  const hint = obstacle(wallet) ?? (online ? null : OFFLINE_HINT);
  return (
    <View style={{ gap: spacing[2] }}>
      <Button
        testID="withdraw"
        label="Vybrat peníze"
        variant="accent"
        disabled={hint !== null}
        onPress={() => {
          router.push('/account/wallet/payout');
        }}
      />
      {hint === null ? null : (
        <Text variant="footnote" tone="secondary" align="center" testID="withdraw-hint">
          {hint}
        </Text>
      )}
    </View>
  );
}

function Account({ query }: { query: ReturnType<typeof usePayoutDetails> }) {
  const router = useRouter();
  // Not «add» to somebody who may have one already.
  if (query.data === undefined) return null;
  const { data: details } = query;
  return (
    <ListRow
      testID="bank-account"
      label={
        details ? `IBAN ${masked(details.ibanLast4)} · ${details.accountHolder}` : 'Přidat bankovní účet'
      }
      onPress={() => {
        router.push('/account/wallet/bank-account');
      }}
    />
  );
}

function Heading({ children }: { children: string }) {
  return (
    <Text variant="title3" accessibilityRole="header">
      {children}
    </Text>
  );
}

function PayoutRow({ payout }: { payout: Payout }) {
  const colors = useColors();
  const { id, status, createdAt, rejectReason, bankReference } = payout;
  return (
    <View
      testID={`payout-${id}`}
      accessible
      style={{
        gap: spacing[1],
        padding: spacing[3],
        borderRadius: radius.lg,
        backgroundColor: colors.bg.raised,
      }}
    >
      <Text variant="bodyStrong">{payoutTitle(payout)}</Text>
      <Text variant="footnote" tone="secondary">
        {formatDay(new Date(createdAt), new Date())}
      </Text>
      <Badge {...PAYOUT_STATUS[status]} />
      {rejectReason ? <Text variant="footnote">{rejectReason}</Text> : null}
      {bankReference ? (
        <Text variant="footnote" tone="secondary">
          {`Reference platby: ${bankReference}`}
        </Text>
      ) : null}
    </View>
  );
}

function Payouts({ list: { query, payouts } }: { list: ReturnType<typeof useMyPayouts> }) {
  if (payouts.length === 0) return null;
  return (
    <View style={{ gap: spacing[3] }}>
      <Heading>Výplaty</Heading>
      {payouts.map((payout) => (
        <PayoutRow key={payout.id} payout={payout} />
      ))}
      {query.hasNextPage ? (
        <TextButton
          testID="more-payouts"
          label="Zobrazit více"
          disabled={query.isFetchingNextPage}
          onPress={() => void query.fetchNextPage()}
        />
      ) : null}
    </View>
  );
}

function Content({ wallet, onRefresh }: { wallet: Wallet; onRefresh: () => void }) {
  const router = useRouter();
  const details = usePayoutDetails();
  const payouts = useMyPayouts();
  const { query, movements } = useMovements();
  const { refetch: refetchDetails } = details;
  const { refetch: refetchPayouts } = payouts.query;
  useRefetchOnFocus(refetchDetails);
  useRefetchOnFocus(refetchPayouts);
  useRefreshErrorToast(payouts.query);
  return (
    <Feed
      query={query}
      items={movements}
      onRefresh={() => {
        onRefresh();
        void refetchDetails();
        void refetchPayouts();
      }}
      header={
        <View style={{ gap: spacing[5] }}>
          <Balance wallet={wallet} />
          <Withdraw wallet={wallet} />
          <Account query={details} />
          <Payouts list={payouts} />
          <Heading>Pohyby</Heading>
        </View>
      }
      empty={
        <EmptyState
          testID="movements-empty"
          icon={WalletIcon}
          title="Zatím žádné pohyby"
          text="Peníze za prodané páry uvidíte tady."
        />
      }
      renderItem={(movement) => (
        <MovementRow
          movement={movement}
          onOpenOrder={(id) => {
            router.push({ pathname: '/account/sales/[id]', params: { id } });
          }}
        />
      )}
    />
  );
}

/** U7 Peněženka (design.md § 6.6). */
export function WalletScreen() {
  const online = useOnline();
  const wallet = useWallet();
  useRefetchOnFocus(wallet.refetch);
  useRefreshErrorToast(wallet);

  const content = () => {
    if (wallet.data) return <Content wallet={wallet.data} onRefresh={() => void wallet.refetch()} />;
    if (wallet.isError) return <ErrorState error={wallet.error} onRetry={() => void wallet.refetch()} />;
    if (!online) return <EmptyState icon={WifiOffIcon} title={OFFLINE_HINT} />;
    return (
      <View style={{ padding: layout.gutter }}>
        <Skeleton testID="wallet-loading">
          <View style={{ gap: spacing[4] }}>
            <SkeletonBlock height={160} rounded="lg" />
            <SkeletonBlock height={96} rounded="lg" />
          </View>
        </Skeleton>
      </View>
    );
  };

  return (
    <TitledScreen title="Peněženka" testID="wallet">
      {content()}
    </TitledScreen>
  );
}
