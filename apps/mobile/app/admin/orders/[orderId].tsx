import { useLocalSearchParams } from 'expo-router';
import { AdminOrderScreen } from '../../../src/features/admin/AdminOrderScreen';

/** AD11 Detail objednávky. */
export default function AdminOrderRoute() {
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  return <AdminOrderScreen orderId={orderId} />;
}
