import { TRACKING_NUMBER, TRACKING_NUMBER_MAX } from '@solecheck/contracts';
import { useState } from 'react';
import { Input } from '../../ui/Input';
import { OrderStepSheet, useSheetStep } from './OrderStepSheet';
import { useOrderActions } from './useOrders';

const HINT = 'Písmena bez diakritiky, číslice, mezery a pomlčky.';

/** «Označit jako odeslané» of U6: the number of the parcel is up to the seller (D2-6). */
export function ShipSheet({ orderId }: { orderId: string }) {
  const { busy, ship } = useOrderActions(orderId);
  const [trackingNumber, setTrackingNumber] = useState('');
  const text = trackingNumber.trim();
  const isValid = text === '' || TRACKING_NUMBER.test(text);
  const { error, submit } = useSheetStep(() => ship(text === '' ? {} : { trackingNumber: text }));
  return (
    <OrderStepSheet
      title="Označit jako odeslané"
      testID="ship-sheet"
      error={error}
      confirm={{
        label: 'Potvrdit odeslání',
        onPress: () => void submit(),
        busy,
        disabled: !isValid,
      }}
    >
      <Input
        testID="tracking-number"
        label="Číslo zásilky (nepovinné)"
        value={trackingNumber}
        onChangeText={setTrackingNumber}
        autoCapitalize="characters"
        autoComplete="off"
        maxLength={TRACKING_NUMBER_MAX}
        error={isValid ? null : HINT}
      />
    </OrderStepSheet>
  );
}
