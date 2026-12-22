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
import { useToast } from '../../ui/Toast';
import { useColors } from '../../ui/theme';
import { AUTH_TEXTS, genericErrorText } from './messages';

const GOOGLE_FAILED = new GoogleSignInFailed().message;

/**
 * «Pokračovat přes Google» (design.md § 8.1 `google`, A0, A1, U1). Closing
 * the browser is not an error; a failure shows a danger banner under the
 * button. While the code is exchanged the button shows a spinner.
 */
export function GoogleSignInButton() {
  const router = useRouter();
  const session = useSession();
  const toast = useToast();
  const colors = useColors();
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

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
      setFailure(error instanceof GoogleSignInFailed ? GOOGLE_FAILED : genericErrorText(error));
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
          // Tokens have no Google pair yet (design.md § 8.1 asks for white / #131314): raised surface + outline.
          backgroundColor: pressed ? colors.bg.controlPressed : colors.bg.raised,
          borderWidth: 1,
          borderColor: colors.border.default,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing[2],
          opacity: online ? 1 : opacity.disabled,
        })}
      >
        {busy ? (
          <ActivityIndicator color={colors.text.primary} />
        ) : (
          <>
            <GoogleLogo size={layout.iconSize.md} />
            <Text variant="button">Pokračovat přes Google</Text>
          </>
        )}
      </Pressable>
      {failure ? <Banner tone="danger" text={failure} testID="google-error" /> : null}
    </View>
  );
}
