import type { HealthResponse } from '@solecheck/contracts';
import { useCallback, useEffect, useState } from 'react';
import { errorMessage, fetchHealth } from '../../api/client';

export type HealthState =
  { kind: 'loading' } | { kind: 'ok'; health: HealthResponse } | { kind: 'error'; message: string };

/**
 * `GET /health` for the Katalog tab until the catalogue arrives (plan.md
 * M0.7 → M2.5): proves the app reaches the API through the shared contract.
 */
export function useServerHealth(): { state: HealthState; reload: () => void } {
  const [state, setState] = useState<HealthState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    fetchHealth().then(
      (health) => {
        if (active) setState({ kind: 'ok', health });
      },
      (error: unknown) => {
        if (active) setState({ kind: 'error', message: errorMessage(error) });
      },
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  const reload = useCallback(() => {
    setState({ kind: 'loading' });
    setAttempt((n) => n + 1);
  }, []);
  return { state, reload };
}
