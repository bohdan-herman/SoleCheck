import { ChangePasswordInput, ERROR_MESSAGES_CS } from '@solecheck/contracts';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ApiError } from '../../api/client';
import { changeOwnPassword } from '../../auth/api';
import { useSession } from '../../auth/session';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { registerPush } from '../../push/notifications';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { FormScreen } from '../../ui/FormScreen';
import { Input } from '../../ui/Input';
import { Text } from '../../ui/Text';
import { useToast } from '../../ui/Toast';
import { errorNotice, type Notice } from '../../api/error-notice';
import { AUTH_TEXTS, serverFieldErrors, validateForm, type FieldErrors } from '../auth/messages';

/** U9a Změna hesla (design.md § 6.6): only for accounts with a password; other devices are signed out. */
export function ChangePasswordScreen() {
  const router = useRouter();
  const session = useSession();
  const toast = useToast();
  const online = useOnline();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit() {
    setNotice(null);
    const form = validateForm(ChangePasswordInput, { currentPassword, newPassword });
    if (!form.ok) {
      setErrors(form.errors);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      await session.withToken(async (token) => {
        await changeOwnPassword(token, form.data);
        // The server has forgotten every device of the account, this one too; the session goes on.
        void registerPush(token);
      });
      toast('Heslo změněno. Ostatní zařízení jsme odhlásili.');
      router.back();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'invalid_credentials') {
        setErrors({ currentPassword: 'Nesprávné heslo.' });
      } else if (error instanceof ApiError && error.code === 'weak_password') {
        setErrors({ newPassword: AUTH_TEXTS.weakPassword });
      } else if (error instanceof ApiError && error.code === 'no_password') {
        setNotice({ text: ERROR_MESSAGES_CS.no_password });
      } else if (!(error instanceof ApiError && error.status === 401)) {
        const fields = serverFieldErrors(error);
        if (fields) setErrors(fields);
        else setNotice(errorNotice(error));
      }
    } finally {
      setSaving(false);
    }
  }

  const hasPassword = session.user?.hasPassword !== false;
  return (
    <FormScreen
      onBack={() => {
        router.back();
      }}
      testID="password-screen"
    >
      <Text variant="title1" accessibilityRole="header">
        Změna hesla
      </Text>
      {hasPassword ? (
        <>
          <Input
            label="Současné heslo"
            value={currentPassword}
            onChangeText={setCurrentPassword}
            error={errors.currentPassword}
            secure
            autoComplete="current-password"
            textContentType="password"
            editable={!saving}
            testID="password-current"
          />
          <Input
            label="Nové heslo"
            value={newPassword}
            onChangeText={setNewPassword}
            error={errors.newPassword}
            helper="Alespoň 10 znaků"
            secure
            autoComplete="new-password"
            textContentType="newPassword"
            editable={!saving}
            testID="password-new"
          />
          {notice ? <Banner tone="danger" {...notice} testID="password-error" /> : null}
          <Button
            label="Změnit heslo"
            onPress={() => void submit()}
            loading={saving}
            disabled={!online}
            testID="password-submit"
          />
          {online ? null : (
            <Text variant="footnote" tone="secondary" align="center">
              {OFFLINE_HINT}
            </Text>
          )}
        </>
      ) : (
        <Banner tone="info" text={ERROR_MESSAGES_CS.no_password} />
      )}
    </FormScreen>
  );
}
