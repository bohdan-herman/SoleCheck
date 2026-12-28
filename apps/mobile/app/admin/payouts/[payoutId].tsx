import { useLocalSearchParams } from 'expo-router';
import { PayoutScreen } from '../../../src/features/admin/PayoutScreen';

/** AD9a Detail výplaty. */
export default function PayoutRoute() {
  const { payoutId } = useLocalSearchParams<{ payoutId: string }>();
  return <PayoutScreen payoutId={payoutId} />;
}
