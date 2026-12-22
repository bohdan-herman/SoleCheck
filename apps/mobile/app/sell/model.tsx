import { useLocalSearchParams } from 'expo-router';
import { ModelScreen } from '../../src/features/sell/ModelScreen';

/** P1 Model; with `listingId` it changes the model of that draft. */
export default function SellModelRoute() {
  const { listingId } = useLocalSearchParams<{ listingId?: string }>();
  return <ModelScreen listingId={listingId} />;
}
