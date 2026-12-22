import { ERROR_MESSAGES_CS } from '@solecheck/contracts';
import { ApiError, GENERIC_ERROR_CS, NetworkError } from './client';

/** What a `Banner` or `ErrorState` shows about a failure; the footnote carries the request id for support. */
export type Notice = { text: string; footnote?: string };

/** A wait in whole minutes, rounded up, for «Zkuste to za {N} min.». */
export function minutesOf(seconds: number | null): number {
  return Math.max(1, Math.ceil((seconds ?? 60) / 60));
}

/** Seconds are readable up to here; a longer wait is given in minutes. */
const MAX_WAIT_IN_SECONDS = 90;

function rateLimitText(retryAfterSeconds: number | null): string {
  if (retryAfterSeconds === null) return ERROR_MESSAGES_CS.rate_limited;
  return retryAfterSeconds > MAX_WAIT_IN_SECONDS
    ? `Moc rychle. Zkuste to za ${minutesOf(retryAfterSeconds)} min.`
    : `Moc rychle. Zkuste to za ${retryAfterSeconds} s.`;
}

/** Any failure a screen has no text of its own for (design.md § 6.9). */
export function errorNotice(error: unknown): Notice {
  if (error instanceof NetworkError) return { text: error.message };
  if (!(error instanceof ApiError)) return { text: GENERIC_ERROR_CS };
  if (error.code === 'rate_limited') return { text: rateLimitText(error.retryAfterSeconds) };
  if (error.code === 'internal_error' || error.status >= 500) {
    return {
      text: GENERIC_ERROR_CS,
      ...(error.requestId ? { footnote: `Kód chyby: ${error.requestId}` } : {}),
    };
  }
  return { text: ERROR_MESSAGES_CS[error.code] };
}
