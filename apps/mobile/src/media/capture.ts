import * as ImagePicker from 'expo-image-picker';

export type PickedPhoto = { uri: string; width: number; height: number };
export type PhotoSource = 'camera' | 'library';
export type CaptureResult =
  { kind: 'picked'; photo: PickedPhoto } | { kind: 'cancelled' } | { kind: 'denied' };

/** Without EXIF from the start; the API strips whatever is left (architecture.md § 12). */
const OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], exif: false, quality: 1 };

/** One photo from the system camera or gallery; only the camera needs a permission. */
export async function capturePhoto(source: PhotoSource): Promise<CaptureResult> {
  if (source === 'camera') {
    const { granted } = await ImagePicker.requestCameraPermissionsAsync();
    if (!granted) return { kind: 'denied' };
  }
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(OPTIONS)
      : await ImagePicker.launchImageLibraryAsync(OPTIONS);
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return { kind: 'cancelled' };
  const { uri, width, height } = asset;
  return { kind: 'picked', photo: { uri, width, height } };
}
