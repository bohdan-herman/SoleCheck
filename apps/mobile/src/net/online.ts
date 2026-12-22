import { useNetworkState } from 'expo-network';

/**
 * Offline as design.md § 5 means it: actions that need the network are
 * disabled with «Vyžaduje připojení». An unknown state (first render) counts
 * as online, so nothing flashes disabled at start.
 */
export function useOnline(): boolean {
  const state = useNetworkState();
  return state.isConnected !== false && state.isInternetReachable !== false;
}

export const OFFLINE_HINT = 'Vyžaduje připojení';
