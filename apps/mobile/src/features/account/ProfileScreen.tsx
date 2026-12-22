import { UpdateMeInput, type AuthProvider, type Me } from '@solecheck/contracts';
import { spacing } from '@solecheck/design/tokens';
import { normalizePhone } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { ApiError } from '../../api/client';
import { updateProfile } from '../../auth/api';
import { useSession } from '../../auth/session';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Banner } from '../../ui/Banner';
import { FormScreen } from '../../ui/FormScreen';
import { Input } from '../../ui/Input';
import { ListRow } from '../../ui/ListRow';
import { Text } from '../../ui/Text';
import { useToast } from '../../ui/Toast';
import { useColors } from '../../ui/theme';
import { errorNotice, type Notice } from '../../api/error-notice';
import { AUTH_TEXTS, serverFieldErrors, validateForm, type FieldErrors } from '../auth/messages';

const PROVIDER_LABELS: Record<AuthProvider, string> = { google: 'Google', credential: 'E-mail a heslo' };
const CZECH_PREFIX = '+420';

/** «+420777123456» → «777 123 456» in the field; other countries keep their prefix. */
function phoneForField(phone: string | null): string {
  if (!phone) return '';
  const czech = /^\+420(\d{3})(\d{3})(\d{3})$/.exec(phone);
  return czech ? `${czech[1] ?? ''} ${czech[2] ?? ''} ${czech[3] ?? ''}` : phone;
}

/** The PATCH body: only what changed; an empty phone clears it. Null = the phone is not a number. */
function changes(user: Me, name: string, phoneText: string): Record<string, unknown> | null {
  const trimmedPhone = phoneText.trim();
  const phone = trimmedPhone === '' ? null : normalizePhone(trimmedPhone);
  if (trimmedPhone !== '' && phone === null) return null;
  return {
    ...(name.trim() === user.name ? {} : { name: name.trim() }),
    ...(phone === user.phone ? {} : { phone }),
  };
}

/** U9 Osobní údaje (design.md § 6.6): name and phone; the e-mail cannot change. */
export function ProfileScreen() {
  const router = useRouter();
  const colors = useColors();
  const { user } = useSession();
  if (!user) {
    return (
      <FormScreen
        onBack={() => {
          router.back();
        }}
        testID="profile-screen"
      >
        <View accessible accessibilityLabel="Načítání">
          <ActivityIndicator color={colors.text.primary} />
        </View>
      </FormScreen>
    );
  }
  // Keyed by the account: the form starts from the loaded profile.
  return <ProfileForm key={user.id} current={user} />;
}

function ProfileForm({ current }: { current: Me }) {
  const router = useRouter();
  const session = useSession();
  const toast = useToast();
  const online = useOnline();
  const colors = useColors();
  const [name, setName] = useState(current.name);
  const [phone, setPhone] = useState(phoneForField(current.phone));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saving, setSaving] = useState(false);
  const pending = changes(current, name, phone);
  const dirty = pending === null || Object.keys(pending).length > 0;

  async function save() {
    setNotice(null);
    const body = changes(current, name, phone);
    if (body === null) {
      setErrors({ phone: AUTH_TEXTS.phoneInvalid });
      return;
    }
    const form = validateForm(UpdateMeInput, body);
    if (!form.ok) {
      setErrors(form.errors);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const updated = await session.withToken((token) => updateProfile(token, form.data));
      session.setUser(updated);
      toast('Změny uloženy');
      router.back();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return;
      const fields = serverFieldErrors(error);
      if (fields) setErrors(fields);
      else setNotice(errorNotice(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormScreen
      onBack={() => {
        router.back();
      }}
      action={
        dirty
          ? {
              label: 'Uložit',
              onPress: () => void save(),
              disabled: saving || !online,
              testID: 'profile-save',
            }
          : null
      }
      testID="profile-screen"
    >
      <Text variant="title1" accessibilityRole="header">
        Osobní údaje
      </Text>
      <Input
        label="Jméno a příjmení"
        value={name}
        onChangeText={setName}
        error={errors.name}
        autoComplete="name"
        textContentType="name"
        autoCapitalize="words"
        editable={!saving}
        testID="profile-name"
      />
      <Input
        label="Telefon"
        value={phone}
        onChangeText={setPhone}
        error={errors.phone}
        helper="Např. 777 123 456. Zahraniční číslo zadejte i s předvolbou."
        prefix={phone.trim().startsWith('+') || phone.trim().startsWith('00') ? undefined : CZECH_PREFIX}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        editable={!saving}
        testID="profile-phone"
      />
      <View style={{ gap: spacing[1] }}>
        <Text variant="subhead">E-mail</Text>
        <Text testID="profile-email">{current.email}</Text>
        <Text variant="footnote" tone="tertiary">
          E-mail nelze změnit
        </Text>
      </View>
      <View style={{ gap: spacing[1] }}>
        <Text variant="subhead">Přihlášení</Text>
        <Text testID="profile-providers">{current.providers.map((p) => PROVIDER_LABELS[p]).join(' / ')}</Text>
      </View>
      {current.hasPassword ? (
        <ListRow
          label="Změna hesla"
          onPress={() => {
            router.push('/account/password');
          }}
          testID="profile-password"
        />
      ) : null}
      {notice ? <Banner tone="danger" {...notice} testID="profile-error" /> : null}
      {saving ? <ActivityIndicator color={colors.text.primary} /> : null}
      {online ? null : (
        <Text variant="footnote" tone="secondary">
          {OFFLINE_HINT}
        </Text>
      )}
    </FormScreen>
  );
}
