import { LoginInput } from '@solecheck/contracts';
import { spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { View, type TextInputInstance } from 'react-native';
import { ApiError } from '../../api/client';
import { signInWithPassword } from '../../auth/api';
import { continueAfterAuth } from '../../auth/gate';
import { useSession } from '../../auth/session';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { FormScreen } from '../../ui/FormScreen';
import { Input } from '../../ui/Input';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { GoogleSignInButton } from './GoogleSignInButton';
import { useToast } from '../../ui/Toast';
import { errorNotice, type Notice } from '../../api/error-notice';
import {
  AUTH_TEXTS,
  serverFieldErrors,
  tooManyAttemptsText,
  validateForm,
  type FieldErrors,
} from './messages';

type LoginNotice = Notice & { googleHint?: boolean };

function noticeFor(error: unknown): LoginNotice {
  if (error instanceof ApiError) {
    if (error.code === 'invalid_credentials') return { text: AUTH_TEXTS.invalidCredentials };
    if (error.code === 'google_account') return { text: AUTH_TEXTS.googleAccount, googleHint: true };
    if (error.code === 'rate_limited') return { text: tooManyAttemptsText(error) };
  }
  return errorNotice(error);
}

/** A1 Přihlášení (design.md § 6.1): Google or e-mail + password. */
export function LoginScreen() {
  const router = useRouter();
  const session = useSession();
  const toast = useToast();
  const online = useOnline();
  const passwordRef = useRef<TextInputInstance>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<LoginNotice | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    // Any length is a valid current password; an empty field is the only client-side problem.
    const form = validateForm(LoginInput, { email: email.trim(), password }, { password: 'Zadejte heslo.' });
    setNotice(null);
    if (!form.ok) {
      setErrors(form.errors);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      const result = await signInWithPassword(form.data);
      await session.signIn(result);
      if (!result.user.emailVerified) toast(AUTH_TEXTS.verifyLater);
      continueAfterAuth(router, result.user);
    } catch (error) {
      const fields = serverFieldErrors(error);
      if (fields) setErrors(fields);
      else setNotice(noticeFor(error));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormScreen
      onClose={() => {
        router.back();
      }}
      testID="login-screen"
    >
      <Text variant="title1" accessibilityRole="header">
        Přihlášení
      </Text>
      <GoogleSignInButton />
      <Text variant="footnote" tone="tertiary" align="center">
        nebo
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
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
        editable={!submitting}
        testID="login-email"
      />
      <Input
        label="Heslo"
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        secure
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
        editable={!submitting}
        inputRef={passwordRef}
        testID="login-password"
      />
      <View style={{ alignItems: 'flex-start' }}>
        <TextButton
          label="Zapomenuté heslo?"
          onPress={() => {
            router.push('/auth/forgot');
          }}
        />
      </View>
      {notice ? (
        <Banner tone="danger" text={notice.text} footnote={notice.footnote} testID="login-error">
          {/* The account exists already: nothing to agree to. */}
          {notice.googleHint ? <GoogleSignInButton showConsent={false} /> : null}
        </Banner>
      ) : null}
      <Button
        label="Přihlásit se"
        onPress={() => void submit()}
        loading={submitting}
        disabled={!online}
        testID="login-submit"
      />
      {online ? null : (
        <Text variant="footnote" tone="secondary" align="center">
          {OFFLINE_HINT}
        </Text>
      )}
      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing[1] }}>
        <Text variant="subhead" tone="secondary">
          Nemáte účet?
        </Text>
        <TextButton
          label="Vytvořit účet"
          onPress={() => {
            router.replace('/auth/register');
          }}
        />
      </View>
    </FormScreen>
  );
}
