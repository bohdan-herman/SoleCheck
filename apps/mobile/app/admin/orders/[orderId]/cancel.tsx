import { useLocalSearchParams } from 'expo-router';
import { CancelOrderSheet } from '../../../../src/features/admin/OrderSheets';

/** «Důvod zrušení». */
export default function CancelOrderRoute() {
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  return <CancelOrderSheet orderId={orderId} />;
}
