import { useRef, useState } from 'react';
import { uploadChatPhoto } from '../../api/chat';
import { useSession } from '../../auth/session';
import type { PickedPhoto } from '../../media/capture';
import { preparePhoto, type PreparedPhoto } from '../../media/compress';
import { UNREADABLE_PHOTO, uploadErrorText } from '../../media/errors';
import { withRetry } from '../../media/upload';
import type { OutgoingMessage } from '../../state/outbox';

export type ChatPhoto =
  | { phase: 'sending'; uri: string }
  | { phase: 'ready'; uri: string; imageKey: string }
  /** `prepared` is missing when the photo could not even be read: then only another one helps. */
  | { phase: 'failed'; uri: string; message: string; prepared: PreparedPhoto | null };

/** The photo of the message being written, uploaded as soon as it is chosen. */
export function useChatPhoto(conversationId: string) {
  const { withToken } = useSession();
  const [photo, setPhoto] = useState<ChatPhoto | null>(null);
  /** Another photo, or none, may have been chosen before the upload ends. */
  const latest = useRef(0);

  const upload = async (prepared: PreparedPhoto, turn: number) => {
    const { uri } = prepared;
    const show = (next: ChatPhoto) => {
      if (turn === latest.current) setPhoto(next);
    };
    show({ phase: 'sending', uri });
    try {
      const { imageKey } = await withRetry(() =>
        withToken((token) => uploadChatPhoto(token, conversationId, prepared)),
      );
      show({ phase: 'ready', uri, imageKey });
    } catch (error) {
      show({ phase: 'failed', uri, message: uploadErrorText(error), prepared });
    }
  };

  const add = async (picked: PickedPhoto) => {
    const turn = ++latest.current;
    const { uri } = picked;
    setPhoto({ phase: 'sending', uri });
    let prepared: PreparedPhoto;
    try {
      prepared = await preparePhoto(picked);
    } catch {
      if (turn === latest.current) {
        setPhoto({ phase: 'failed', uri, message: UNREADABLE_PHOTO, prepared: null });
      }
      return;
    }
    await upload(prepared, turn);
  };

  return {
    photo,
    add,
    retry: () => {
      if (photo?.phase === 'failed' && photo.prepared) void upload(photo.prepared, ++latest.current);
    },
    clear: () => {
      latest.current += 1;
      setPhoto(null);
    },
  };
}

export function sendable(photo: ChatPhoto | null): OutgoingMessage['photo'] {
  return photo?.phase === 'ready' ? { imageKey: photo.imageKey, uri: photo.uri } : null;
}
