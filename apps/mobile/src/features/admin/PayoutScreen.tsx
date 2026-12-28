import type { AdminPayout } from '@solecheck/contracts';
import { spacing } from '@solecheck/design/tokens';
import { formatCzk, formatIban, isOpenPayout } from '@solecheck/domain';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { Alert, View } from 'react-native';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Badge } from '../../ui/Badge';
import { BottomBar } from '../../ui/BottomBar';
import { Button } from '../../ui/Button';
import { Copyable } from '../../ui/Copyable';
import { DetailFrame } from '../../ui/DetailFrame';
import { Section } from '../../ui/Section';
import { Text } from '../../ui/Text';
import { useToast } from '../../ui/Toast';
import { momentOf } from '../orders/status';
import { masked, PAYOUT_STATUS } from '../wallet/status';
import { useBankDetails, usePayout, usePayoutDecision } from './usePayouts';

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View accessible>
      <Text variant="footnote" tone="secondary">
        {label}
      </Text>
      <Text>{value}</Text>
    </View>
  );
}

/** The number itself only after a tap, which the server writes down. */
function BankAccount({ payout: { id, ibanLast4, accountHolder } }: { payout: AdminPayout }) {
  const online = useOnline();
  const { iban, busy, reveal } = useBankDetails(id);
  return (
    <Section title="Bankovní účet" testID="payout-account">
      <Fact label="Majitel účtu" value={accountHolder} />
      {iban === null ? (
        <>
          <Fact label="IBAN" value={masked(ibanLast4)} />
          <Button
            testID="reveal-iban"
            label="Zobrazit IBAN"
            size="md"
            variant="secondary"
            loading={busy}
            disabled={!online}
            onPress={() => void reveal()}
          />
          <Text variant="footnote" tone="secondary">
            Zobrazení se zaznamená.
          </Text>
        </>
      ) : (
        <Copyable label="IBAN" value={formatIban(iban)} copied={iban} />
      )}
    </Section>
  );
}

function Facts({ payout }: { payout: AdminPayout }) {
  const { user, amountCzk, status, createdAt, decidedAt, walletAvailableCzk, rejectReason, bankReference } =
    payout;
  const now = new Date();
  return (
    <Section title={formatCzk(amountCzk)}>
      <Badge {...PAYOUT_STATUS[status]} testID="payout-status" />
      <Fact label="Prodejce" value={user.name} />
      <Fact label="Zůstatek v peněžence" value={formatCzk(walletAvailableCzk)} />
      <Fact label="Žádost o výplatu" value={momentOf(createdAt, now) ?? ''} />
      {decidedAt ? <Fact label={PAYOUT_STATUS[status].label} value={momentOf(decidedAt, now) ?? ''} /> : null}
      {rejectReason ? <Fact label="Důvod zamítnutí" value={rejectReason} /> : null}
      {bankReference ? <Fact label="Reference platby" value={bankReference} /> : null}
    </Section>
  );
}

/** «Schválit» may be left out: a transfer that is already made is marked as paid right away (§ 6.3). */
function ApproveButton({ payout: { id, amountCzk } }: { payout: AdminPayout }) {
  const online = useOnline();
  const toast = useToast();
  const { busy, decide } = usePayoutDecision(id);
  const send = async () => {
    const result = await decide({ action: 'approve' });
    if (result?.outcome === 'done') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else if (result) toast(result.text);
  };
  return (
    <Button
      testID="approve-payout"
      label="Schválit"
      variant="secondary"
      loading={busy}
      disabled={!online}
      onPress={() => {
        Alert.alert('Schválit výplatu?', formatCzk(amountCzk), [
          { text: 'Zrušit', style: 'cancel' },
          { text: 'Schválit', onPress: () => void send() },
        ]);
      }}
    />
  );
}

function Actions({ payout }: { payout: AdminPayout }) {
  const router = useRouter();
  const online = useOnline();
  const { id: payoutId, status } = payout;
  if (!isOpenPayout(status)) return null;
  return (
    <BottomBar
      testID="payout-actions"
      secondary={
        <Button
          testID="reject-payout"
          label="Zamítnout"
          variant="danger"
          disabled={!online}
          onPress={() => {
            router.push({ pathname: '/admin/payouts/[payoutId]/reject', params: { payoutId } });
          }}
        />
      }
      primary={
        <Button
          testID="pay-payout"
          label="Označit jako vyplacené"
          disabled={!online}
          onPress={() => {
            router.push({ pathname: '/admin/payouts/[payoutId]/paid', params: { payoutId } });
          }}
        />
      }
    >
      {status === 'requested' ? <ApproveButton payout={payout} /> : null}
      {online ? null : (
        <Text variant="footnote" tone="secondary" align="center">
          {OFFLINE_HINT}
        </Text>
      )}
    </BottomBar>
  );
}

/** AD9a Detail výplaty (design.md § 6.7). */
export function PayoutScreen({ payoutId }: { payoutId: string }) {
  return (
    <DetailFrame
      title="Detail výplaty"
      testID="admin-payout"
      name="payout"
      query={usePayout(payoutId)}
      actions={(payout) => <Actions payout={payout} />}
    >
      {(payout) => (
        <View style={{ gap: spacing[5] }}>
          <Facts payout={payout} />
          <BankAccount payout={payout} />
        </View>
      )}
    </DetailFrame>
  );
}
