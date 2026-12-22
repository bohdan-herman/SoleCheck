import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useLayoutEffect, useState, type ReactNode } from 'react';
import { useOnline } from '../net/online';
import { NetworkError } from './client';

/** The catalogue may be this old before a returning screen asks again (facets are cached as long on the server). */
const STALE_MS = 60_000;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: STALE_MS,
        // An answer from the server, even an error, is an answer; only a lost connection is worth one more try.
        retry: (failures, error) => error instanceof NetworkError && failures < 1,
      },
    },
  });
}

/** React Query for server data; it pauses offline and refreshes when the network returns. */
export function QueryProvider({ children, client }: { children: ReactNode; client?: QueryClient }) {
  const [queryClient] = useState(() => client ?? createQueryClient());
  const online = useOnline();
  // Before the effects in which the screens below start their queries.
  useLayoutEffect(() => {
    onlineManager.setOnline(online);
  }, [online]);
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
