import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { PickedPhoto } from './capture';

/** api.yaml `uploadListingPhoto`: the longer side of both files. */
const FULL_SIDE = 1600;
const THUMB_SIDE = 480;
const QUALITY = 0.8;
/** Below this, stitching and labels are hard to read (plan.md M3.3). */
const GOOD_SHORT_SIDE = 1080;

export type PreparedPhoto = {
  /** On the device, to show while it is being sent. */
  uri: string;
  full: string;
  thumb: string;
};

export function isLowResolution({ width, height }: PickedPhoto): boolean {
  return Math.min(width, height) < GOOD_SHORT_SIDE;
}

/** The longer side brought down to `side`; a smaller photo is never enlarged. */
export function targetSize(
  { width, height }: PickedPhoto,
  side: number,
): { width: number } | { height: number } | null {
  if (Math.max(width, height) <= side) return null;
  return width >= height ? { width: side } : { height: side };
}

async function jpeg(photo: PickedPhoto, side: number): Promise<{ uri: string; base64: string }> {
  const context = ImageManipulator.manipulate(photo.uri);
  const size = targetSize(photo, side);
  const image = await (size ? context.resize(size) : context).renderAsync();
  const { uri, base64 } = await image.saveAsync({ base64: true, compress: QUALITY, format: SaveFormat.JPEG });
  if (!base64) throw new Error('the photo could not be read');
  return { uri, base64 };
}

/** The two JPEGs the API takes, also from HEIC or PNG; one after another, because full photos are big in memory. */
export async function preparePhoto(photo: PickedPhoto): Promise<PreparedPhoto> {
  const full = await jpeg(photo, FULL_SIDE);
  const thumb = await jpeg(photo, THUMB_SIDE);
  return { uri: full.uri, full: full.base64, thumb: thumb.base64 };
}
