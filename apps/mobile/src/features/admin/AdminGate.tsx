import { Redirect } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useSession } from '../../auth/session';
import { useColors } from '../../ui/theme';
import { useToast } from '../../ui/Toast';

function NoAccess() {
  const toast = useToast();
  useEffect(() => {
    toast('Na tuto stránku nemáte přístup');
  }, [toast]);
  return <Redirect href="/account" />;
}

/** Keeps others out of the screens; the data itself is guarded by the server. */
export function AdminGate({ children }: { children: ReactNode }) {
  const { state, user } = useSession();
  const colors = useColors();
  if (state.status === 'loading') {
    return (
      <View
        accessible
        accessibilityLabel="Načítání"
        style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.bg.canvas }}
      >
        <ActivityIndicator color={colors.text.primary} />
      </View>
    );
  }
  return user?.role === 'admin' ? children : <NoAccess />;
}
