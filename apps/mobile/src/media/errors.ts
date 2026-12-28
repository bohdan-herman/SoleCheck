import { ApiError } from '../api/client';
import { errorNotice } from '../api/error-notice';

export const UNREADABLE_PHOTO = 'Fotku se nepodařilo zpracovat. Zkuste jinou.';

/** What the server may have against the photo itself. */
export const PHOTO_ERRORS = {
  payload_too_large: 'Fotka je příliš velká',
  unsupported_media_type: 'Tento formát nepodporujeme, vyfoťte ji znovu',
} as const;

export function uploadErrorText(error: unknown): string {
  if (
    error instanceof ApiError &&
    (error.code === 'payload_too_large' || error.code === 'unsupported_media_type')
  ) {
    return PHOTO_ERRORS[error.code];
  }
  return errorNotice(error).text;
}
