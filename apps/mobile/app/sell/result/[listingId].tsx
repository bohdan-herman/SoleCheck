import { useLocalSearchParams } from 'expo-router';
import { ResultScreen } from '../../../src/features/ai-check/ResultScreen';

/** P5 Výsledek kontroly, after sending and from a notification. */
export default function SellResultRoute() {
  const { listingId } = useLocalSearchParams<{ listingId: string }>();
  return <ResultScreen listingId={listingId} />;
}
