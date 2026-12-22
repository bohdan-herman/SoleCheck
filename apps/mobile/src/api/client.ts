import {
  ApiErrorBody,
  ERROR_MESSAGES_CS,
  type ApiErrorCode,
  type ApiErrorDetails,
} from '@solecheck/contracts';
import type { z } from 'zod';
import { readApiBaseUrl } from './config';

const API_PREFIX = '/api/v1';
const REQUEST_TIMEOUT_MS = 15_000;

/** Shown when neither the server nor a screen has a more specific text (design.md § 6.9). */
export const GENERIC_ERROR_CS = ERROR_MESSAGES_CS.internal_error;

/**
 * The server answered with an error status. `code` comes from the api.yaml
 * `Error` envelope; a body that is not that envelope (a proxy page, an old
 * server) still becomes an ApiError with the generic code for its status.
 */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly requestId: string | null = null,
    readonly details?: ApiErrorDetails,
    /** `Retry-After` of a 429, in seconds. */
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
  }
}

/** No answer at all: offline, DNS, TLS or timeout. Callers keep the user's input. */
export class NetworkError extends Error {
  override readonly name = 'NetworkError';
  constructor() {
    super('Nepodařilo se spojit se serverem. Zkontrolujte připojení.');
  }
}

/** The server answered 2xx with a body that does not match the contract. */
export class InvalidResponseError extends Error {
  override readonly name = 'InvalidResponseError';
  constructor() {
    super(GENERIC_ERROR_CS);
  }
}

function fallbackCode(status: number): ApiErrorCode {
  if (status === 401) return 'unauthenticated';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 413) return 'payload_too_large';
  if (status === 429) return 'rate_limited';
  return 'internal_error';
}

function retryAfter(response: Response): number | null {
  const seconds = Number(response.headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

async function toApiError(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  const parsed = ApiErrorBody.safeParse(body);
  if (parsed.success) {
    const { code, message, requestId, details } = parsed.data.error;
    return new ApiError(response.status, code, message, requestId, details, retryAfter(response));
  }
  const code = fallbackCode(response.status);
  return new ApiError(response.status, code, ERROR_MESSAGES_CS[code], null, undefined, retryAfter(response));
}

export type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  baseUrl?: string;
  timeoutMs?: number;
  /** Session token from SecureStore; sent as `Authorization: Bearer`. */
  token?: string | null;
  headers?: Record<string, string>;
};

/** A form goes out as it is, with the content type and boundary set by fetch; anything else as JSON. */
function encodeBody(body: unknown): { headers: Record<string, string>; body?: BodyInit } {
  if (body === undefined) return { headers: {} };
  if (body instanceof FormData) return { headers: {}, body };
  return { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

/** The raw response of a successful request; every failure is thrown as a typed error. */
async function send(path: string, options: RequestOptions): Promise<Response> {
  const baseUrl = options.baseUrl ?? readApiBaseUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const { headers, ...payload } = encodeBody(options.body);
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${API_PREFIX}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        accept: 'application/json',
        ...headers,
        ...options.headers,
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      },
      signal: controller.signal,
      ...payload,
    });
  } catch {
    throw new NetworkError();
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw await toApiError(response);
  return response;
}

/**
 * A JSON request to `/api/v1{path}`. The answer is parsed with the shared
 * contract (never trusted as is); errors become ApiError, NetworkError or
 * InvalidResponseError.
 */
export async function requestJson<S extends z.ZodType>(
  path: string,
  schema: S,
  options: RequestOptions = {},
): Promise<z.output<S>> {
  const response = await send(path, options);
  const json: unknown = await response.json().catch(() => undefined);
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new InvalidResponseError();
  return parsed.data;
}

/** A request whose success has no body (202, 204). */
export async function requestNoContent(path: string, options: RequestOptions = {}): Promise<void> {
  await send(path, options);
}

/** Czech text for any error a request can raise. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError || error instanceof NetworkError) return error.message;
  return GENERIC_ERROR_CS;
}
