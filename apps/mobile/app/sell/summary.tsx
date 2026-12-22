import { Redirect, useLocalSearchParams } from 'expo-router';
import { SummaryScreen } from '../../src/features/sell/SummaryScreen';

/** P4 Souhrn of the draft `listingId`. */
export default function SellSummaryRoute() {
  const { listingId } = useLocalSearchParams<{ listingId?: string }>();
  return listingId === undefined ? <Redirect href="/sell" /> : <SummaryScreen listingId={listingId} />;
}
