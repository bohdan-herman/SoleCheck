import { useLocalSearchParams } from 'expo-router';
import { ResultScreen } from '../../src/features/checkout/ResultScreen';

/** K5 Výsledek platby. */
export default function ResultRoute() {
  const { paymentId } = useLocalSearchParams<{ paymentId: string }>();
  return <ResultScreen key={paymentId} paymentId={paymentId} />;
}
