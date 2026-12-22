import { useLocalSearchParams } from 'expo-router';
import { ListingDetailScreen } from '../../src/features/listing-detail/ListingDetailScreen';

/** C5 Detail inzerátu. */
export default function ListingRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ListingDetailScreen id={id} />;
}
