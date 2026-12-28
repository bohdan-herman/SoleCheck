import { useLocalSearchParams } from 'expo-router';
import { ShipSheet } from '../../../../src/features/orders/ShipSheet';

/** «Číslo zásilky» of U6. */
export default function ShipRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ShipSheet orderId={id} />;
}
