import type { ReactNode } from 'react';
import type { GateReason } from '../../auth/pending-intent';
import { useSession } from '../../auth/session';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import { SignInOptions } from './SignInOptions';

type Props = { title: string; reason: GateReason; google?: ReactNode; children: ReactNode; testID: string };

/**
 * Tabs Prodat and Zprávy show a guest the same ways in as A0, inline
 * (design.md § 3.2–3.3); a signed-in user sees the tab itself.
 */
export function GuestGate({ title, reason, google, children, testID }: Props) {
  const { state } = useSession();
  if (state.status === 'signedIn') return children;
  return (
    <Screen testID={testID}>
      <Text variant="title1" accessibilityRole="header">
        {title}
      </Text>
      {state.status === 'signedOut' ? <SignInOptions reason={reason} google={google} /> : null}
    </Screen>
  );
}
