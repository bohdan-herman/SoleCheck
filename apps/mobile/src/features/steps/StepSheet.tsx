import { layout, spacing } from '@solecheck/design/tokens';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Banner } from '../../ui/Banner';
import { Button, type ButtonVariant } from '../../ui/Button';
import { Text } from '../../ui/Text';
import { useToast } from '../../ui/Toast';
import type { StepResult } from './useStep';

/**
 * Sends a step from its sheet: back to the detail once it is done or makes no
 * sense any more. What has not worked is said in the sheet itself, a toast
 * would stay hidden under it.
 */
export function useSheetStep(send: () => Promise<StepResult | null>, doneText?: string) {
  const router = useRouter();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setError(null);
    const result = await send();
    if (result === null) return;
    if (result.outcome === 'failed') {
      setError(result.text);
      return;
    }
    if (result.outcome === 'changed') {
      toast(result.text);
    } else {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (doneText !== undefined) toast(doneText);
    }
    router.back();
  };
  return { error, submit };
}

type Props = {
  title: string;
  testID: string;
  /** The fields of the step. */
  children: ReactNode;
  error: string | null;
  confirm: { label: string; onPress: () => void; busy: boolean; disabled?: boolean; variant?: ButtonVariant };
};

/** A sheet with what one step needs to know. */
export function StepSheet({ title, testID, children, error, confirm }: Props) {
  const online = useOnline();
  const { label, onPress, busy, disabled = false, variant = 'primary' } = confirm;
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        testID={testID}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: layout.gutter, paddingTop: spacing[6], gap: spacing[4] }}
      >
        <Text variant="title2" accessibilityRole="header">
          {title}
        </Text>
        {children}
        {error === null ? null : <Banner testID={`${testID}-error`} tone="danger" text={error} />}
        {online ? null : (
          <Text variant="footnote" tone="secondary" align="center">
            {OFFLINE_HINT}
          </Text>
        )}
        <Button
          testID={`${testID}-confirm`}
          label={label}
          variant={variant}
          loading={busy}
          disabled={!online || disabled}
          onPress={onPress}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
