import type { PhotoAngle } from '@solecheck/contracts';
import { useCallback, useState } from 'react';
import type { PickedPhoto } from '../../media/capture';
import { isLowResolution, preparePhoto, type PreparedPhoto } from '../../media/compress';
import { UNREADABLE_PHOTO, uploadErrorText } from '../../media/errors';
import { useSelling } from './useSelling';

export type SlotUpload =
  | { phase: 'sending'; uri: string }
  /** Chosen, and sent only with the rest of a form (AD8). */
  | { phase: 'chosen'; uri: string }
  /** `prepared` is missing when the photo could not even be read: then only another one helps. */
  | { phase: 'failed'; uri: string; message: string; prepared: PreparedPhoto | null };

type Uploads = Partial<Record<PhotoAngle, SlotUpload>>;

/** Each photo is prepared and sent as soon as it is chosen, independently of the others (P3). */
export function usePhotoUploads(listingId: string) {
  const { uploadPhoto } = useSelling();
  const [uploads, setUploads] = useState<Uploads>({});
  /** Angles changed on this screen: what the AI said about the old photo no longer counts. */
  const [replaced, setReplaced] = useState<readonly PhotoAngle[]>([]);
  const [lowResolution, setLowResolution] = useState<readonly PhotoAngle[]>([]);

  const setSlot = useCallback((angle: PhotoAngle, upload: SlotUpload | undefined) => {
    setUploads(({ [angle]: _previous, ...others }) => (upload ? { ...others, [angle]: upload } : others));
  }, []);

  const send = useCallback(
    async (angle: PhotoAngle, prepared: PreparedPhoto) => {
      const { uri } = prepared;
      setSlot(angle, { phase: 'sending', uri });
      try {
        await uploadPhoto(listingId, angle, prepared);
        setSlot(angle, undefined);
        setReplaced((current) => [...current, angle]);
      } catch (error) {
        setSlot(angle, { phase: 'failed', uri, message: uploadErrorText(error), prepared });
      }
    },
    [listingId, setSlot, uploadPhoto],
  );

  const add = useCallback(
    async (angle: PhotoAngle, photo: PickedPhoto) => {
      setLowResolution((current) => [
        ...current.filter((item) => item !== angle),
        ...(isLowResolution(photo) ? [angle] : []),
      ]);
      setSlot(angle, { phase: 'sending', uri: photo.uri });
      let prepared: PreparedPhoto;
      try {
        prepared = await preparePhoto(photo);
      } catch {
        setSlot(angle, { phase: 'failed', uri: photo.uri, message: UNREADABLE_PHOTO, prepared: null });
        return;
      }
      await send(angle, prepared);
    },
    [send, setSlot],
  );

  /** After «Odebrat» nothing is left to say about the photo. */
  const forget = useCallback(
    (angle: PhotoAngle) => {
      setSlot(angle, undefined);
      setReplaced((current) => [...current, angle]);
      setLowResolution((current) => current.filter((item) => item !== angle));
    },
    [setSlot],
  );

  return { uploads, replaced, lowResolution, add, send, forget };
}
