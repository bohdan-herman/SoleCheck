import { useEffect, useState } from 'react';
import { create } from 'zustand';

/** Whether the WebSocket works right now; only the connection itself changes it. */
export const useRealtimeStatus = create<{ connected: boolean }>()(() => ({ connected: false }));

/** True once there has been no connection for `delayMs`: a short gap is not worth a notice. */
export function useDisconnectedFor(delayMs: number): boolean {
  const connected = useRealtimeStatus((state) => state.connected);
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (connected) return;
    const timer = setTimeout(() => {
      setLate(true);
    }, delayMs);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [connected, delayMs]);
  return late;
}
