import { Redirect, useLocalSearchParams } from 'expo-router';
import { DetailsScreen } from '../../src/features/sell/DetailsScreen';

/** P2 Detaily of the draft `listingId`. */
export default function SellDetailsRoute() {
  const { listingId } = useLocalSearchParams<{ listingId?: string }>();
  return listingId === undefined ? <Redirect href="/sell" /> : <DetailsScreen listingId={listingId} />;
}
