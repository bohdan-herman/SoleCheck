// jest-expo's automatic mock returns nothing from useNetworkState; under Jest
// the device is online unless a test mocks 'expo-network' itself.
export function useNetworkState() {
  return { isConnected: true, isInternetReachable: true, type: 'WIFI' };
}
