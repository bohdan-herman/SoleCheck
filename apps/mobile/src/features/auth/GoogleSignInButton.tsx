import { layout, opacity, radius, spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { continueAfterAuth } from '../../auth/gate';
import { GoogleSignInFailed, signInWithGoogle } from '../../auth/google';
import { useSession } from '../../auth/session';
import { useOnline } from '../../net/online';
import { Banner } from '../../ui/Banner';
import { GoogleLogo } from '../../ui/GoogleLogo';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useToast } from '../../ui/Toast';
import { useColors } from '../../ui/theme';
import { LegalLink } from './LegalLink';
import { errorNotice, type Notice } from '../../api/error-notice';
import { AUTH_TEXTS } from './messages';

type Failure = Notice & { offerNewPassword?: boolean };

function failureOf(error: unknown): Failure {
  if (!(error instanceof GoogleSignInFailed)) return errorNotice(error);
  return error.reason === 'email_not_verified'
    ? { text: AUTH_TEXTS.googleUnverified, offerNewPassword: true }
    : { text: AUTH_TEXTS.googleFailed };
}

type Props = {
  /**
   * The consent line. The server records the terms as accepted when Google
   * creates an account, so the text has to be there before the tap; only
   * «this account uses Google» in A1 leaves it out.
   */
  showConsent?: boolean;
};

/**
 * The Google block (design.md § 6.1 A0), the same in A0, A1, U1 and the guest
 * tabs: button, failure banner, consent. Closing the browser is not an error.
 */
export function GoogleSignInButton({ showConsent = true }: Props) {
  const router = useRouter();
  const session = useSession();
  const toast = useToast();
  const colors = useColors();
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  async function start() {
    setFailure(null);
    setBusy(true);
    try {
      const result = await signInWithGoogle();
      if (!result) return;
      await session.signIn(result);
      if (!result.user.emailVerified) toast(AUTH_TEXTS.verifyLater);
      continueAfterAuth(router, result.user);
    } catch (error) {
      setFailure(failureOf(error));
    } finally {
      setBusy(false);
    }
  }

  const disabled = busy || !online;
  return (
    <View style={{ gap: spacing[2] }}>
      <Pressable
        testID="google-sign-in"
        onPress={() => void start()}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={busy ? 'Pokračovat přes Google, načítání' : 'Pokračovat přes Google'}
        accessibilityState={{ disabled, busy }}
        style={({ pressed }) => ({
          minHeight: layout.buttonHeight.lg,
          borderRadius: radius.lg,
          backgroundColor: pressed ? colors.google.bgPressed : colors.google.bg,
          borderWidth: 1,
          borderColor: colors.google.border,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing[2],
          opacity: online ? 1 : opacity.disabled,
        })}
      >
        {busy ? (
          <ActivityIndicator color={colors.google.fg} />
        ) : (
          <>
            <GoogleLogo size={layout.iconSize.md} />
            <Text variant="button" color={colors.google.fg}>
              Pokračovat přes Google
            </Text>
          </>
        )}
      </Pressable>
      {failure ? (
        <Banner tone="danger" text={failure.text} footnote={failure.footnote} testID="google-error">
          {failure.offerNewPassword ? (
            <View style={{ alignItems: 'flex-start' }}>
              <TextButton
                label="Nastavit nové heslo"
                onPress={() => {
                  router.push('/auth/forgot');
                }}
                testID="google-new-password"
              />
            </View>
          ) : null}
        </Banner>
      ) : null}
      {showConsent ? (
        <Text variant="footnote" tone="secondary" testID="google-consent">
          Pokud ještě nemáte účet, přihlášením přes Google ho vytvoříte a souhlasíte s{' '}
          <LegalLink doc="terms" /> a <LegalLink doc="privacy" />.
        </Text>
      ) : null}
    </View>
  );
}
