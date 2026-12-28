import { BANK_REFERENCE_MAX, PAYOUT_REASON_MAX } from '@solecheck/contracts';
import { useState } from 'react';
import { Input } from '../../ui/Input';
import { StepSheet, useSheetStep } from '../steps/StepSheet';
import { usePayoutDecision } from './usePayouts';

/** «Označit jako vyplacené» of AD9a, after the money has been sent from the bank. */
export function PaidSheet({ payoutId }: { payoutId: string }) {
  const { busy, decide } = usePayoutDecision(payoutId);
  const [bankReference, setBankReference] = useState('');
  const text = bankReference.trim();
  const { error, submit } = useSheetStep(() =>
    decide({ action: 'mark_paid', ...(text === '' ? {} : { bankReference: text }) }),
  );
  return (
    <StepSheet
      title="Označit jako vyplacené"
      testID="paid-sheet"
      error={error}
      confirm={{ label: 'Označit jako vyplacené', onPress: () => void submit(), busy }}
    >
      <Input
        testID="bank-reference"
        label="Reference platby z banky (nepovinné)"
        value={bankReference}
        onChangeText={setBankReference}
        autoComplete="off"
        maxLength={BANK_REFERENCE_MAX}
        helper="Uvidí ji prodejce."
      />
    </StepSheet>
  );
}

/** «Zamítnout» of AD9a: the money goes back to the wallet of the seller, who reads why. */
export function RejectPayoutSheet({ payoutId }: { payoutId: string }) {
  const { busy, decide } = usePayoutDecision(payoutId);
  const [reason, setReason] = useState('');
  const text = reason.trim();
  const { error, submit } = useSheetStep(() => decide({ action: 'reject', reason: text }));
  return (
    <StepSheet
      title="Zamítnout výplatu"
      testID="reject-payout-sheet"
      error={error}
      confirm={{
        label: 'Zamítnout výplatu',
        onPress: () => void submit(),
        busy,
        disabled: text === '',
        variant: 'danger',
      }}
    >
      <Input
        testID="payout-reason"
        label="Důvod zamítnutí"
        value={reason}
        onChangeText={setReason}
        multiline
        maxLength={PAYOUT_REASON_MAX}
        helper={`Uvidí ho prodejce. ${reason.length}/${PAYOUT_REASON_MAX}`}
      />
    </StepSheet>
  );
}
