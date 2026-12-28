import { useSession } from '../../auth/session';
import { Text } from '../../ui/Text';
import { StepSheet, useSheetStep } from '../steps/StepSheet';
import { ACCOUNT_PRIVACY, BankAccountFields, useBankAccount } from './BankAccountFields';
import { usePayoutDetails, useSaveDetails } from './useWallet';

/** U8a Bankovní účet (design.md § 6.6). */
export function BankAccountSheet() {
  const { user } = useSession();
  const { data: saved } = usePayoutDetails();
  const { account, fields } = useBankAccount(saved?.accountHolder ?? user?.name ?? '');
  const { busy, save } = useSaveDetails();
  const { error, submit } = useSheetStep(
    () => (account === null ? Promise.resolve(null) : save(account)),
    'Změny uloženy',
  );
  return (
    <StepSheet
      title="Bankovní účet"
      testID="bank-account-sheet"
      error={error}
      confirm={{ label: 'Uložit', onPress: () => void submit(), busy, disabled: account === null }}
    >
      <BankAccountFields {...fields} />
      <Text variant="footnote" tone="secondary">
        {ACCOUNT_PRIVACY}
      </Text>
    </StepSheet>
  );
}
