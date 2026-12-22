import { render } from '@testing-library/react-native';
import { QueryClient } from '@tanstack/react-query';
import type { ReactElement, ReactNode } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryProvider } from '../api/query';
import { SessionProvider } from '../auth/session';
import { ToastProvider } from '../ui/Toast';

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

/** Its own cache for every test, no retries to wait for and no timers left behind. */
export function createTestQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
}

/** Renders a screen with the providers of the root layout (gestures, safe area, toasts, server data, session). */
export function renderWithProviders(ui: ReactElement) {
  const client = createTestQueryClient();
  // As a wrapper, so that `rerender` keeps the providers and their state.
  const wrapper = ({ children }: { children: ReactNode }) => (
    <GestureHandlerRootView>
      <SafeAreaProvider initialMetrics={METRICS}>
        <ToastProvider>
          <QueryProvider client={client}>
            <SessionProvider>{children}</SessionProvider>
          </QueryProvider>
        </ToastProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
  return render(ui, { wrapper });
}
