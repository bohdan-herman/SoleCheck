import type { PayoutDetails, Wallet } from '@solecheck/contracts';
import { spacing } from '@solecheck/design/tokens';
import { formatCount, formatCzk, ibanLast4 } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { useSession } from '../../auth/session';
import { CheckboxRow } from '../../ui/ChoiceRow';
import { ErrorState } from '../../ui/EmptyState';
import { Input } from '../../ui/Input';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { StepSheet, useSheetStep } from '../steps/StepSheet';
import { ACCOUNT_PRIVACY, BankAccountFields, useBankAccount } from './BankAccountFields';
import { masked } from './status';
import { belowMinimum, TOO_MUCH, usePayoutDetails, useRequestPayout, useWallet } from './useWallet';

const BY_HAND = 'Peníze posíláme ručně, obvykle do několika pracovních dnů.';
/** More digits than any wallet will ever have. */
const MAX_DIGITS = 9;

const digitsOf = (text: string) => text.replace(/\D/g, '').replace(/^0+/, '').slice(0, MAX_DIGITS);

function amountError(amountCzk: number, { availableCzk, payoutMinCzk }: Wallet): string | null {
  if (amountCzk > availableCzk) return TOO_MUCH;
  return amountCzk < payoutMinCzk ? belowMinimum(payoutMinCzk) : null;
}

type Known = { wallet: Wallet; saved: PayoutDetails | null };

function PayoutForm(known: Known) {
  /** As it was when the request was sent: the wallet changes while the sheet is closing. */
  const [sent, setSent] = useState<Known | null>(null);
  const { wallet, saved } = sent ?? known;
  const router = useRouter();
  const { user } = useSession();
  /** Null until something is typed: then it is all there is. */
  const [typed, setTyped] = useState<string | null>(null);
  const sum = typed ?? String(wallet.availableCzk);
  const [isRemembered, setIsRemembered] = useState(false);
  const { account, fields } = useBankAccount(user?.name ?? '');
  const { busy, ask } = useRequestPayout(wallet.payoutMinCzk);
  const amountCzk = Number(sum);
  const error = sum === '' ? null : amountError(amountCzk, wallet);
  const last4 = saved?.ibanLast4 ?? (account ? ibanLast4(account.iban) : null);
  const { error: refusal, submit } = useSheetStep(async () => {
    const bankAccount =
      saved === null && account ? { bankAccount: account, saveBankAccount: isRemembered } : {};
    setSent(known);
    const result = await ask({ amountCzk, ...bankAccount });
    if (result?.outcome === 'done') return result;
    setSent(null);
    if (result?.code !== 'payout_details_missing') return result;
    // Nothing is saved any more: the sheet for that comes instead of this one.
    router.replace('/account/wallet/bank-account');
    return null;
  }, 'Žádost o výplatu odeslána');
  const amount = formatCzk(amountCzk);
  const confirm = () => {
    Alert.alert(`Odeslat žádost o výplatu ${amount} na účet ${masked(last4 ?? '')}?`, undefined, [
      { text: 'Zrušit', style: 'cancel' },
      { text: 'Odeslat', onPress: () => void submit() },
    ]);
  };
  return (
    <StepSheet
      title="Výplata"
      testID="payout-sheet"
      error={refusal}
      confirm={{
        label: sum === '' ? 'Požádat o výplatu' : `Požádat o výplatu ${amount}`,
        onPress: confirm,
        busy,
        disabled: sum === '' || error !== null || last4 === null,
        variant: 'accent',
      }}
    >
      <View>
        <Input
          testID="payout-amount"
          label="Částka"
          suffix="Kč"
          keyboardType="number-pad"
          value={sum === '' ? '' : formatCount(amountCzk)}
          onChangeText={(text) => {
            setTyped(digitsOf(text));
          }}
          error={error}
        />
        <View style={{ alignItems: 'flex-start' }}>
          <TextButton
            testID="payout-all"
            label="Vše"
            onPress={() => {
              setTyped(null);
            }}
          />
        </View>
      </View>
      {saved === null ? (
        <View style={{ gap: spacing[4] }}>
          <BankAccountFields {...fields} />
          <CheckboxRow
            testID="remember-account"
            label="Zapamatovat účet"
            selected={isRemembered}
            onPress={() => {
              setIsRemembered(!isRemembered);
            }}
          />
          <Text variant="footnote" tone="secondary">
            {`${ACCOUNT_PRIVACY} ${BY_HAND}`}
          </Text>
        </View>
      ) : (
        <Text variant="footnote" tone="secondary">
          {`Na účet IBAN ${masked(saved.ibanLast4)}. ${BY_HAND}`}
        </Text>
      )}
    </StepSheet>
  );
}

/** U8 Výplata (design.md § 6.6). */
export function PayoutSheet() {
  const wallet = useWallet();
  const details = usePayoutDetails();
  if (wallet.data && details.data !== undefined) {
    return <PayoutForm wallet={wallet.data} saved={details.data} />;
  }
  const failed = [wallet, details].find(({ isError }) => isError);
  if (failed) {
    return (
      <ErrorState
        error={failed.error}
        onRetry={() => {
          void wallet.refetch();
          void details.refetch();
        }}
      />
    );
  }
  return (
    <View style={{ padding: spacing[6] }}>
      <Skeleton testID="payout-loading">
        <SkeletonBlock height={160} rounded="lg" />
      </Skeleton>
    </View>
  );
}
