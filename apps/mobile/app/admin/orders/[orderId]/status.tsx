import { useLocalSearchParams } from 'expo-router';
import { StatusSheet } from '../../../../src/features/admin/OrderSheets';

/** The next step of the order, with a note. */
export default function OrderStatusRoute() {
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  return <StatusSheet orderId={orderId} />;
}
