import { useLocalSearchParams } from 'expo-router';
import { PhotosScreen } from '../../../src/features/listing-detail/PhotosScreen';

/** C6 Galerie; `photo` is the position to open at. */
export default function PhotosRoute() {
  const { id, photo } = useLocalSearchParams<{ id: string; photo?: string }>();
  return <PhotosScreen id={id} initialPosition={Number(photo) || 0} />;
}
