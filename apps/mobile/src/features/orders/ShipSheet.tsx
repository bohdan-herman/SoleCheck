import { TRACKING_NUMBER, TRACKING_NUMBER_MAX } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/Input';
import { Text } from '../../ui/Text';
import { useToast } from '../../ui/Toast';
import { useOrderActions } from './useOrders';

const HINT = 'Písmena bez diakritiky, číslice, mezery a pomlčky.';

/** «Označit jako odeslané» of U6: the number of the parcel is up to the seller (D2-6). */
export function ShipSheet({ orderId }: { orderId: string }) {
  const router = useRouter();
  const online = useOnline();
  const toast = useToast();
  const { busy, ship } = useOrderActions(orderId);
  const [trackingNumber, setTrackingNumber] = useState('');
  const [error, setError] = useState<string | null>(null);
  const text = trackingNumber.trim();
  const isValid = text === '' || TRACKING_NUMBER.test(text);
  const send = async () => {
    setError(null);
    const result = await ship(text === '' ? {} : { trackingNumber: text });
    // A toast would stay hidden under the sheet, so the sheet says itself what has not worked.
    if (result?.outcome === 'failed') setError(result.text);
    else if (result) {
      if (result.outcome === 'changed') toast(result.text);
      else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    }
  };
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        testID="ship-sheet"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: layout.gutter, paddingTop: spacing[6], gap: spacing[4] }}
      >
        <Text variant="title2" accessibilityRole="header">
          Označit jako odeslané
        </Text>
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
        {error === null ? null : <Banner testID="ship-error" tone="danger" text={error} />}
        {online ? null : (
          <Text variant="footnote" tone="secondary" align="center">
            {OFFLINE_HINT}
          </Text>
        )}
        <Button
          testID="ship-confirm"
          label="Potvrdit odeslání"
          loading={busy}
          disabled={!online || !isValid}
          onPress={() => void send()}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
