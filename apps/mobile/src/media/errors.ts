import { ApiError } from '../api/client';
import { errorNotice } from '../api/error-notice';

export const UNREADABLE_PHOTO = 'Fotku se nepodařilo zpracovat. Zkuste jinou.';

export function uploadErrorText(error: unknown): string {
  if (error instanceof ApiError && error.code === 'payload_too_large') return 'Fotka je příliš velká';
  if (error instanceof ApiError && error.code === 'unsupported_media_type') {
    return 'Tento formát nepodporujeme, vyfoťte ji znovu';
  }
  return errorNotice(error).text;
}
