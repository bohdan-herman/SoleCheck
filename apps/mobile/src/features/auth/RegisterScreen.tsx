import { RegisterInput } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { PASSWORD_MIN_LENGTH } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ApiError } from '../../api/client';
import { registerAccount } from '../../auth/api';
import { useSession } from '../../auth/session';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { FormScreen } from '../../ui/FormScreen';
import { CheckIcon } from '../../ui/icons';
import { Input } from '../../ui/Input';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { AUTH_TEXTS, genericErrorText, serverFieldErrors, validateForm, type FieldErrors } from './messages';

/** «Alespoň 10 znaků» with a live check (design.md A2). */
function PasswordLength({ length }: { length: number }) {
  const colors = useColors();
  const enough = length >= PASSWORD_MIN_LENGTH;
  return (
    <View
      style={{ flexDirection: 'row', gap: spacing[1], alignItems: 'center' }}
      accessibilityLabel={enough ? 'Heslo má alespoň 10 znaků' : 'Heslo musí mít alespoň 10 znaků'}
    >
      {enough ? (
        <CheckIcon size={layout.iconSize.sm} strokeWidth={layout.iconStroke} color={colors.success.text} />
      ) : null}
      <Text variant="footnote" tone={enough ? 'success' : 'tertiary'}>
        Alespoň 10 znaků
      </Text>
    </View>
  );
}

/** A2 Registrace (design.md § 6.1). Registering means accepting the terms (footnote, D2-3 placeholders). */
export function RegisterScreen() {
  const router = useRouter();
  const session = useSession();
  const online = useOnline();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [emailTaken, setEmailTaken] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    const form = validateForm(RegisterInput, {
      name: name.trim(),
      email: email.trim(),
      password,
      acceptTerms: true,
    });
    setNotice(null);
    setEmailTaken(false);
    if (!form.ok) {
      setErrors(form.errors);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      await session.signIn(await registerAccount(form.data));
      router.replace('/auth/verify');
    } catch (error) {
      if (error instanceof ApiError && error.code === 'email_taken') {
        setErrors({ email: AUTH_TEXTS.emailTaken });
        setEmailTaken(true);
      } else if (error instanceof ApiError && error.code === 'weak_password') {
        setErrors({ password: AUTH_TEXTS.weakPassword });
      } else {
        const fields = serverFieldErrors(error);
        if (fields) setErrors(fields);
        else setNotice(genericErrorText(error));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormScreen
      onClose={() => {
        router.back();
      }}
      testID="register-screen"
    >
      <Text variant="title1" accessibilityRole="header">
        Registrace
      </Text>
      <Input
        label="Jméno a příjmení"
        value={name}
        onChangeText={setName}
        error={errors.name}
        autoComplete="name"
        textContentType="name"
        autoCapitalize="words"
        editable={!submitting}
        testID="register-name"
      />
      <Input
        label="E-mail"
        value={email}
        onChangeText={setEmail}
        error={errors.email}
        keyboardType="email-address"
        autoComplete="email"
        textContentType="username"
        autoCapitalize="none"
        editable={!submitting}
        testID="register-email"
      />
      {emailTaken ? (
        <View style={{ alignItems: 'flex-start' }}>
          <TextButton
            label="Přihlásit se"
            onPress={() => {
              router.replace('/auth');
            }}
            testID="register-sign-in"
          />
        </View>
      ) : null}
      <Input
        label="Heslo"
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        secure
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
        editable={!submitting}
        testID="register-password"
      />
      <PasswordLength length={password.length} />
      {notice ? <Banner tone="danger" text={notice} testID="register-error" /> : null}
      <Button
        label="Vytvořit účet"
        onPress={() => void submit()}
        loading={submitting}
        disabled={!online}
        testID="register-submit"
      />
      {online ? null : (
        <Text variant="footnote" tone="secondary" align="center">
          {OFFLINE_HINT}
        </Text>
      )}
      <Text variant="footnote" tone="secondary">
        Registrací souhlasíte s{' '}
        <Text
          variant="footnote"
          tone="link"
          accessibilityRole="link"
          onPress={() => {
            router.push('/legal/terms');
          }}
        >
          Obchodními podmínkami
        </Text>{' '}
        a{' '}
        <Text
          variant="footnote"
          tone="link"
          accessibilityRole="link"
          onPress={() => {
            router.push('/legal/privacy');
          }}
        >
          Zásadami ochrany osobních údajů
        </Text>
        .
      </Text>
    </FormScreen>
  );
}
