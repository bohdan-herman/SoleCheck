import { Redirect, useLocalSearchParams } from 'expo-router';
import { PhotosStepScreen } from '../../src/features/sell/PhotosStepScreen';

/** P3 Fotky of the draft `listingId`. */
export default function SellPhotosRoute() {
  const { listingId } = useLocalSearchParams<{ listingId?: string }>();
  return listingId === undefined ? <Redirect href="/sell" /> : <PhotosStepScreen listingId={listingId} />;
}
