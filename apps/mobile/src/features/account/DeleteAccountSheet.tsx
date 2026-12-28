import { Redirect } from 'expo-router';
import { useState } from 'react';
import { ApiError } from '../../api/client';
import { errorNotice } from '../../api/error-notice';
import { signOutSession } from '../../auth/api';
import { GoogleSignInFailed, signInWithGoogle } from '../../auth/google';
import { useSession } from '../../auth/session';
import { useOnline } from '../../net/online';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/Input';
import { Text } from '../../ui/Text';
import { AUTH_TEXTS, tooManyAttemptsText } from '../auth/messages';
import { StepSheet } from '../steps/StepSheet';

const EXPLANATION =
  'Smažeme vaše jméno, e-mail a telefon a odhlásíme vás. Inzeráty stáhneme z prodeje. Konverzace a objednávky ' +
  'zůstanou kvůli druhé straně a účetnictví, místo jména se zobrazí „Smazaný uživatel“. Tuto akci nelze vrátit.';

/** design.md U10; the shorter texts of the contract say the same without what to do about it. */
const REFUSALS: Partial<Record<ApiError['code'], string>> = {
  open_orders: 'Účet teď nelze smazat: máte nedokončené objednávky. Dokončete je a zkuste to znovu.',
  wallet_not_empty: 'Účet teď nelze smazat: v peněžence máte peníze. Nejdřív si je vyberte.',
  last_admin: 'Účet teď nelze smazat: jste jediný administrátor.',
};

const OTHER_GOOGLE_ACCOUNT = 'Vyberte stejný Google účet, kterým jste přihlášeni.';

function refusalText(error: unknown): string {
  if (error instanceof GoogleSignInFailed)
    return error.reason === 'other_account' ? OTHER_GOOGLE_ACCOUNT : AUTH_TEXTS.googleFailed;
  if (!(error instanceof ApiError)) return errorNotice(error).text;
  if (error.code === 'rate_limited') return tooManyAttemptsText(error);
  return REFUSALS[error.code] ?? errorNotice(error).text;
}

/**
 * «Smazat účet» of U10: what will happen, then the password, or a new sign-in
 * for an account that has only Google (architecture.md § 10.5). The password
 * lives in this field and nowhere else.
 */
export function DeleteAccountSheet() {
  const session = useSession();
  const online = useOnline();
  const { user, state } = session;
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [busy, setBusy] = useState<'google' | 'delete' | null>(null);
  if (state.status === 'signedIn' && !user) return <Redirect href="/account" />;

  async function run(what: 'google' | 'delete', work: () => Promise<void>) {
    setError(null);
    setPasswordError(null);
    setBusy(what);
    try {
      await work();
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : null;
      if (code === 'reauth_required') setIsConfirmed(false);
      if (code === 'invalid_credentials') {
        setPasswordError('Nesprávné heslo.');
        // A password set on another phone: the profile here does not know about it yet.
        if (user?.hasPassword === false) await session.refresh();
      } else if (code !== 'unauthenticated') setError(refusalText(failure));
    } finally {
      setBusy(null);
    }
  }

  const confirmWithGoogle = () =>
    run('google', async () => {
      if (!user) return;
      const fresh = await signInWithGoogle({ reauthUserId: user.id });
      if (fresh === null) return;
      // The server has refused anybody else. What follows cannot be taken back, so the app looks as well.
      const isSame = fresh.user.id === user.id;
      // Of the two sessions one is not needed any more; if the server cannot be told, it runs out by itself.
      const spare = isSame && state.status === 'signedIn' ? state.token : fresh.token;
      if (isSame) await session.signIn(fresh);
      await signOutSession(spare, null).catch(() => undefined);
      if (isSame) setIsConfirmed(true);
      else setError(OTHER_GOOGLE_ACCOUNT);
    });

  const remove = () => run('delete', () => session.deleteAccount(user?.hasPassword ? { password } : {}));

  return (
    <StepSheet
      title="Smazat účet"
      testID="delete-account"
      error={error}
      confirm={{
        label: 'Smazat účet',
        variant: 'danger',
        busy: busy === 'delete',
        disabled: busy === 'google' || (user?.hasPassword ? password === '' : !isConfirmed),
        onPress: () => void remove(),
      }}
    >
      <Text>{EXPLANATION}</Text>
      {user?.hasPassword ? (
        <Input
          label="Heslo"
          value={password}
          onChangeText={setPassword}
          error={passwordError}
          secure
          autoComplete="current-password"
          textContentType="password"
          editable={busy === null}
          testID="delete-account-password"
        />
      ) : null}
      {user && !user.hasPassword && !isConfirmed ? (
        <Button
          label="Potvrdit přes Google"
          variant="secondary"
          loading={busy === 'google'}
          disabled={!online}
          onPress={() => void confirmWithGoogle()}
          testID="delete-account-google"
        />
      ) : null}
    </StepSheet>
  );
}
