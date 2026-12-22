import { spacing } from '@solecheck/design/tokens';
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
import { errorNotice, type Notice } from '../../api/error-notice';
import { codeErrorText } from './messages';
import { ResendCodeButton } from './ResendCodeButton';

type Props = {
  /** A3 right after registration (a code was just sent, «Ověřím později» shown) or the A6 gate. */
  mode: 'screen' | 'gate';
};

/** A3 Ověření e-mailu / A6 Ověřte e-mail (design.md § 6.1, § 3.3): one form, two openings. */
export function VerifyEmailForm({ mode }: Props) {
  const router = useRouter();
  const session = useSession();
  const online = useOnline();
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  // A6 opens any time after registration and sends nothing by itself: the old code may be gone.
  const [sent, setSent] = useState(mode === 'screen');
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
        setNotice(errorNotice(error));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: spacing[4] }} testID="verify-email">
      <Text variant={mode === 'screen' ? 'title1' : 'title2'} accessibilityRole="header">
        {mode === 'screen' ? 'Zkontrolujte e-mail' : 'Nejdřív ověřte e-mail'}
      </Text>
      <Text variant="callout" tone="secondary">
        {sent ? 'Poslali jsme 6místný kód na ' : 'Zadejte 6místný kód, který přišel na '}
        <Text variant="callout">{email}</Text>
        {sent ? '. Platí 15 minut.' : '. Nemáte ho, nebo už neplatí? Pošlete si nový.'}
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
      {notice ? <Banner tone="danger" {...notice} testID="verify-error" /> : null}
      <View style={{ alignItems: 'flex-start' }}>
        <ResendCodeButton
          send={() => session.withToken((token) => requestVerificationCode(token))}
          justSent={mode === 'screen'}
          label={sent ? 'Poslat kód znovu' : 'Poslat kód'}
          onNotice={(value) => {
            setNotice(value);
            if (value === null) setCodeError(null);
          }}
          onSent={() => {
            setSent(true);
          }}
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
