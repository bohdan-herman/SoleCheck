import {
  ERROR_MESSAGES_CS,
  type ApiErrorBody,
  type ApiErrorCode,
  type ApiErrorDetails,
} from '@solecheck/contracts';
import type { Context, ErrorHandler, NotFoundHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { AppEnv } from '../../env.ts';
import { errorCodeOf } from './error-code.ts';
import { log } from './log.ts';

/** An expected failure with a stable code (api.yaml `Error`); the message is safe to show. */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: ApiErrorCode,
    message: string = ERROR_MESSAGES_CS[code],
    readonly details?: ApiErrorDetails,
    /** Seconds for the `Retry-After` header of a 429. */
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

/** The account was deleted while the request was on its way (migration 0019). */
const ACCOUNT_DELETED = 'SC401';

const CODE_BY_STATUS: Partial<Record<number, ApiErrorCode>> = {
  400: 'validation_failed',
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
  413: 'payload_too_large',
  415: 'unsupported_media_type',
  429: 'rate_limited',
};

/**
 * The single place that writes an error response. Accepts any context because
 * middleware typed without the app's env (bodyLimit) uses it too; the request
 * id is always set by the first middleware.
 */
export function errorResponse(
  c: Context,
  status: ContentfulStatusCode,
  code: ApiErrorCode,
  message: string = ERROR_MESSAGES_CS[code],
  details?: ApiErrorDetails,
) {
  const requestId = (c as Context<AppEnv>).get('requestId');
  const body: ApiErrorBody = {
    error: { code, message, requestId, ...(details === undefined ? {} : { details }) },
  };
  return c.json(body, status);
}

export const onError: ErrorHandler<AppEnv> = (err, c) => {
  if (err instanceof ApiError) {
    if (err.retryAfterSeconds !== undefined) c.header('Retry-After', String(err.retryAfterSeconds));
    return errorResponse(c, err.status, err.code, err.message, err.details);
  }
  if (err instanceof HTTPException) {
    const code = CODE_BY_STATUS[err.status];
    if (code) return errorResponse(c, err.status, code);
  }
  if (errorCodeOf(err)?.split('<').includes(ACCOUNT_DELETED)) {
    return errorResponse(c, 401, 'unauthenticated');
  }
  // Unexpected: log the error class and the codes only. Messages can carry row data
  // (e.g. Postgres constraint details), and stack traces never leave the server.
  log('error', {
    event: 'unhandled_error',
    requestId: c.get('requestId'),
    errorName: err.name,
    errorCode: errorCodeOf(err),
  });
  return errorResponse(c, 500, 'internal_error');
};

export const notFound: NotFoundHandler<AppEnv> = (c) => errorResponse(c, 404, 'not_found');
