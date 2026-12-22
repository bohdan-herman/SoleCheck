import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';

/**
 * Coming back to a screen refreshes what may have changed elsewhere; the
 * first visit loads by itself. Pass a stable function, e.g. a query's `refetch`.
 */
export function useRefetchOnFocus(refetch: () => unknown): void {
  const visited = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (visited.current) void refetch();
      visited.current = true;
    }, [refetch]),
  );
}
