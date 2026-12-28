import { ACCOUNT_HOLDER_MAX, ACCOUNT_HOLDER_MIN, IBAN_INPUT_MAX } from '@solecheck/contracts';
import { bankAccountToIban, formatIban } from '@solecheck/domain';
import { useState } from 'react';
import { Input } from '../../ui/Input';
import { INVALID_ACCOUNT } from './useWallet';

/** An IBAN goes apart in fours while it is typed; a Czech number stays as it is. */
export function groupedAccount(text: string): string {
  return /^\s*[a-z]{2}/i.test(text) ? formatIban(text.replace(/\s/g, '').toUpperCase()) : text;
}

/**
 * The account number and its holder. They live only here, in the state of a
 * sheet, and are gone when it closes. `account` is null until both are valid.
 */
export function useBankAccount(defaultHolder: string) {
  const [number, setNumber] = useState('');
  const [typedHolder, setHolder] = useState<string | null>(null);
  const holder = typedHolder ?? defaultHolder;
  const iban = bankAccountToIban(number);
  const accountHolder = holder.trim();
  const isComplete = iban !== null && accountHolder.length >= ACCOUNT_HOLDER_MIN;
  return {
    account: isComplete ? { iban, accountHolder } : null,
    fields: { number, setNumber, holder, setHolder, iban },
  };
}

type Props = ReturnType<typeof useBankAccount>['fields'];

export function BankAccountFields({ number, setNumber, holder, setHolder, iban }: Props) {
  /** Not while the number is still being typed: every beginning of one is wrong. */
  const [isLeft, setIsLeft] = useState(false);
  const isCzech = iban !== null && number.includes('/');
  return (
    <>
      <Input
        testID="account-number"
        label="Číslo účtu nebo IBAN"
        value={number}
        onChangeText={(text) => {
          setIsLeft(false);
          setNumber(groupedAccount(text));
        }}
        onBlur={() => {
          setIsLeft(true);
        }}
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect={false}
        maxLength={IBAN_INPUT_MAX}
        placeholder="123456789/0800"
        error={isLeft && number.trim() !== '' && iban === null ? INVALID_ACCOUNT : null}
        helper={isCzech ? `IBAN: ${formatIban(iban)}` : undefined}
      />
      <Input
        testID="account-holder"
        label="Majitel účtu"
        value={holder}
        onChangeText={setHolder}
        autoCapitalize="words"
        autoComplete="name"
        maxLength={ACCOUNT_HOLDER_MAX}
      />
    </>
  );
}

export const ACCOUNT_PRIVACY = 'Ukládáme ho šifrovaně, zobrazujeme jen poslední 4 číslice.';
