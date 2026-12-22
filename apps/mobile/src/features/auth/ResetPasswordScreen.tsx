import { ResetPasswordInput } from '@solecheck/contracts';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ApiError } from '../../api/client';
import { requestPasswordReset, resetPasswordWithCode } from '../../auth/api';
import { useSession } from '../../auth/session';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { CodeInput } from '../../ui/CodeInput';
import { FormScreen } from '../../ui/FormScreen';
import { Input } from '../../ui/Input';
import { Text } from '../../ui/Text';
import { useToast } from '../../ui/Toast';
import { errorNotice, type Notice } from '../../api/error-notice';
import { AUTH_TEXTS, codeErrorText, validateForm, type FieldErrors } from './messages';
import { ResendCodeButton } from './ResendCodeButton';

/** A5 Nové heslo (design.md § 6.1). Opened without an address there is nothing to reset: back to A4. */
export function ResetPasswordScreen() {
  const { email } = useLocalSearchParams<{ email?: string }>();
  return typeof email === 'string' && email !== '' ? (
    <ResetPasswordForm email={email} />
  ) : (
    <Redirect href="/auth/forgot" />
  );
}

/** Code + new password; the server signs every device out. */
function ResetPasswordForm({ email }: { email: string }) {
  const router = useRouter();
  const session = useSession();
  const toast = useToast();
  const online = useOnline();
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    const form = validateForm(ResetPasswordInput, { email, code, newPassword });
    setNotice(null);
    if (!form.ok) {
      setErrors(form.errors);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      await resetPasswordWithCode(form.data);
      // Every session of the account was revoked, this device's included.
      if (session.state.status === 'signedIn') await session.signOut();
      toast(AUTH_TEXTS.passwordChanged);
      router.replace('/auth');
    } catch (error) {
      const codeText = codeErrorText(error);
      if (codeText) setErrors({ code: codeText });
      else if (error instanceof ApiError && error.code === 'weak_password')
        setErrors({ newPassword: AUTH_TEXTS.weakPassword });
      else setNotice(errorNotice(error));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormScreen
      onClose={() => {
        router.back();
      }}
      testID="reset-screen"
    >
      <Text variant="title1" accessibilityRole="header">
        Nové heslo
      </Text>
      <Text variant="callout" tone="secondary">
        Zadejte kód, který přišel na <Text variant="callout">{email}</Text>, a zvolte nové heslo.
      </Text>
      <CodeInput
        value={code}
        onChange={setCode}
        onComplete={() => undefined}
        invalid={errors.code !== undefined}
        disabled={submitting}
        testID="reset-code"
      />
      {errors.code ? (
        <Text variant="footnote" tone="danger" accessibilityRole="alert" testID="reset-code-error">
          {errors.code}
        </Text>
      ) : null}
      <View style={{ alignItems: 'flex-start' }}>
        <ResendCodeButton
          send={() => requestPasswordReset({ email })}
          justSent
          label="Poslat kód znovu"
          onNotice={setNotice}
          onSent={() => {
            // The old code stopped working with the new one on its way.
            setCode('');
            setErrors({});
          }}
          testID="reset-resend"
        />
      </View>
      <Input
        label="Nové heslo"
        value={newPassword}
        onChangeText={setNewPassword}
        error={errors.newPassword}
        helper="Alespoň 10 znaků"
        secure
        autoComplete="new-password"
        textContentType="newPassword"
        editable={!submitting}
        testID="reset-password"
      />
      {notice ? <Banner tone="danger" {...notice} testID="reset-error" /> : null}
      <Button
        label="Nastavit heslo"
        onPress={() => void submit()}
        loading={submitting}
        disabled={!online}
        testID="reset-submit"
      />
      {online ? null : (
        <Text variant="footnote" tone="secondary" align="center">
          {OFFLINE_HINT}
        </Text>
      )}
    </FormScreen>
  );
}
