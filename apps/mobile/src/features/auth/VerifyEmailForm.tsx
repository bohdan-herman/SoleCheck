import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ApiError } from '../../api/client';
import { confirmVerificationCode, requestVerificationCode } from '../../auth/api';
import { continueAfterAuth } from '../../auth/gate';
import { clearPendingIntent } from '../../auth/pending-intent';
import { useSession } from '../../auth/session';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Banner } from '../../ui/Banner';
import { CodeInput } from '../../ui/CodeInput';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { codeErrorText, genericErrorText, resendLimitText } from './messages';
import { formatCountdown, useCooldown } from './useCooldown';

const RESEND_SECONDS = 60;

type Props = {
  /** A3 right after registration (a code was just sent, «Ověřím později» shown) or the A6 gate. */
  mode: 'screen' | 'gate';
};

/** A3 Ověření e-mailu / A6 Ověřte e-mail (design.md § 6.1, § 3.3): the same content. */
export function VerifyEmailForm({ mode }: Props) {
  const router = useRouter();
  const session = useSession();
  const online = useOnline();
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cooldown = useCooldown(mode === 'screen' ? RESEND_SECONDS : 0);
  const email = session.user?.email ?? '';

  async function confirm(value: string) {
    setBusy(true);
    setNotice(null);
    try {
      const user = await session.withToken((token) => confirmVerificationCode(token, value));
      session.setUser(user);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      continueAfterAuth(router, user);
    } catch (error) {
      const text = codeErrorText(error);
      if (text) {
        setCodeError(text);
        setCode('');
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      } else if (!(error instanceof ApiError && error.status === 401)) {
        setNotice(genericErrorText(error));
      }
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setNotice(null);
    setCodeError(null);
    try {
      await session.withToken((token) => requestVerificationCode(token));
      cooldown.restart(RESEND_SECONDS);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'rate_limited') {
        setNotice(resendLimitText(error));
        cooldown.restart(error.retryAfterSeconds ?? RESEND_SECONDS);
      } else if (!(error instanceof ApiError && error.status === 401)) {
        setNotice(genericErrorText(error));
      }
    }
  }

  return (
    <View style={{ gap: 16 }} testID="verify-email">
      <Text variant={mode === 'screen' ? 'title1' : 'title2'} accessibilityRole="header">
        {mode === 'screen' ? 'Zkontrolujte e-mail' : 'Nejdřív ověřte e-mail'}
      </Text>
      <Text variant="callout" tone="secondary">
        Poslali jsme 6místný kód na <Text variant="callout">{email}</Text>. Platí 15 minut.
      </Text>
      <CodeInput
        value={code}
        onChange={(value) => {
          setCode(value);
          if (value.length > 0) setCodeError(null);
        }}
        onComplete={(value) => void confirm(value)}
        invalid={codeError !== null}
        disabled={busy || !online}
        testID="verify-code"
      />
      {codeError ? (
        <Text variant="footnote" tone="danger" accessibilityRole="alert" testID="verify-code-error">
          {codeError}
        </Text>
      ) : null}
      {notice ? <Banner tone="danger" text={notice} testID="verify-error" /> : null}
      <View style={{ alignItems: 'flex-start' }}>
        <TextButton
          label={
            cooldown.secondsLeft > 0
              ? `Poslat znovu za ${formatCountdown(cooldown.secondsLeft)}`
              : 'Poslat kód znovu'
          }
          onPress={() => void resend()}
          disabled={cooldown.secondsLeft > 0 || !online}
          testID="verify-resend"
        />
        {online ? null : (
          <Text variant="footnote" tone="secondary">
            {OFFLINE_HINT}
          </Text>
        )}
        {mode === 'screen' ? (
          <TextButton
            label="Ověřím později"
            onPress={() => {
              // Selling, chat and checkout need the verified address: a pending action waits for A6.
              clearPendingIntent();
              if (router.canDismiss()) router.dismissAll();
            }}
            testID="verify-later"
          />
        ) : null}
      </View>
    </View>
  );
}
