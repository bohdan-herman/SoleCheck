import { ForgotPasswordInput } from '@solecheck/contracts';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ApiError } from '../../api/client';
import { requestPasswordReset } from '../../auth/api';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { FormScreen } from '../../ui/FormScreen';
import { Input } from '../../ui/Input';
import { Text } from '../../ui/Text';
import { useToast } from '../../ui/Toast';
import { errorNotice, type Notice } from '../../api/error-notice';
import { AUTH_TEXTS, resendLimitText, validateForm, type FieldErrors } from './messages';

/** A4 Zapomenuté heslo: always the same answer, whether the address has an account or not. */
export function ForgotPasswordScreen() {
  const router = useRouter();
  const toast = useToast();
  const online = useOnline();
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    const form = validateForm(ForgotPasswordInput, { email: email.trim() });
    setNotice(null);
    if (!form.ok) {
      setErrors(form.errors);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      await requestPasswordReset(form.data);
      toast(AUTH_TEXTS.resetSent);
      router.replace({ pathname: '/auth/reset', params: { email: form.data.email } });
    } catch (error) {
      setNotice(
        error instanceof ApiError && error.code === 'rate_limited'
          ? { text: resendLimitText(error) }
          : errorNotice(error),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormScreen
      onClose={() => {
        router.back();
      }}
      testID="forgot-screen"
    >
      <Text variant="title1" accessibilityRole="header">
        Zapomenuté heslo
      </Text>
      <Text variant="callout" tone="secondary">
        Zadejte e-mail k účtu. Pošleme vám kód pro nastavení nového hesla.
      </Text>
      <Input
        label="E-mail"
        value={email}
        onChangeText={setEmail}
        error={errors.email}
        keyboardType="email-address"
        autoComplete="email"
        textContentType="username"
        autoCapitalize="none"
        returnKeyType="send"
        onSubmitEditing={() => void submit()}
        editable={!submitting}
        testID="forgot-email"
      />
      {notice ? <Banner tone="danger" {...notice} testID="forgot-error" /> : null}
      <Button
        label="Poslat kód"
        onPress={() => void submit()}
        loading={submitting}
        disabled={!online}
        testID="forgot-submit"
      />
      {online ? null : (
        <Text variant="footnote" tone="secondary" align="center">
          {OFFLINE_HINT}
        </Text>
      )}
    </FormScreen>
  );
}
