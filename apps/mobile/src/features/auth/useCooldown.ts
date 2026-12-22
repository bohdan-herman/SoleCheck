import { useCallback, useEffect, useState } from 'react';

function secondsUntil(deadline: number): number {
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1_000));
}

/**
 * «Poslat znovu za 0:42» (design.md A3): seconds left until the action is
 * allowed again. Counted from a deadline, so a paused JS thread (app in the
 * background) does not stretch the wait.
 */
export function useCooldown(initialSeconds: number): {
  secondsLeft: number;
  restart: (seconds?: number) => void;
} {
  const [deadline, setDeadline] = useState(() => Date.now() + initialSeconds * 1_000);
  const [secondsLeft, setSecondsLeft] = useState(() => secondsUntil(deadline));
  useEffect(() => {
    const timer = setInterval(() => {
      const left = secondsUntil(deadline);
      setSecondsLeft(left);
      if (left === 0) clearInterval(timer);
    }, 1_000);
    return () => {
      clearInterval(timer);
    };
  }, [deadline]);
  const restart = useCallback((seconds = 60) => {
    setDeadline(Date.now() + seconds * 1_000);
    setSecondsLeft(seconds);
  }, []);
  return { secondsLeft, restart };
}

export function formatCountdown(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
