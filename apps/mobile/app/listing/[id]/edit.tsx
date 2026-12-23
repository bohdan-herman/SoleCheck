import { useLocalSearchParams } from 'expo-router';
import { EditListingSheet } from '../../../src/features/sell/EditListingSheet';

/** «Cena a popis» of the seller's own published listing. */
export default function EditListingRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EditListingSheet listingId={id} />;
}
