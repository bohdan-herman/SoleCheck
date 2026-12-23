import type { PushData } from '@solecheck/contracts';
import { z } from 'zod';
import { log } from '../security/log.ts';

/**
 * Expo Push over its REST API (ADR-12). Neither tokens nor texts are ever
 * logged; Expo's error messages repeat the token, so only its codes are.
 */
export type PushMessage = { to: string; title: string; data: PushData };

const PushStatus = z.object({
  status: z.enum(['ok', 'error']),
  id: z.string().optional(),
  details: z.object({ error: z.string().optional() }).nullish(),
});
/** The answer for one message, or later for its receipt; `id` is what to ask for the receipt with. */
export type PushStatus = z.infer<typeof PushStatus>;

/** Expo or the way to it is out of order; the same messages may be sent again. */
export class PushUnavailableError extends Error {
  override readonly name = 'PushUnavailableError';
}

export interface PushSender {
  /** At most PUSH_CHUNK messages; one answer for each, in the same order. */
  send(messages: readonly PushMessage[]): Promise<PushStatus[]>;
  /** At most RECEIPT_CHUNK ids; those Expo does not know (yet) are missing. */
  receipts(ids: readonly string[]): Promise<ReadonlyMap<string, PushStatus>>;
}

/** Limits of Expo's API. */
export const PUSH_CHUNK = 100;
export const RECEIPT_CHUNK = 1000;

const ENDPOINT = 'https://exp.host/--/api/v2/push';
const TIMEOUT_MS = 10_000;
/** Created by the app (src/push/register.ts). */
const ANDROID_CHANNEL = 'default';

type FetchFn = (input: string, init: RequestInit) => Promise<Response>;

const Sent = z.object({ data: z.array(PushStatus) });
const Receipts = z.object({ data: z.record(z.string(), PushStatus) });

export class ExpoPushSender implements PushSender {
  constructor(
    private readonly accessToken: string,
    private readonly fetchFn: FetchFn = (input, init) => fetch(input, init),
  ) {}

  async send(messages: readonly PushMessage[]): Promise<PushStatus[]> {
    const body = messages.map((message) => ({
      ...message,
      sound: 'default',
      priority: 'high',
      channelId: ANDROID_CHANNEL,
    }));
    const { data } = await this.#post('send', body, Sent);
    if (data.length !== messages.length) throw new PushUnavailableError('unexpected number of answers');
    return data;
  }

  async receipts(ids: readonly string[]): Promise<ReadonlyMap<string, PushStatus>> {
    const { data } = await this.#post('getReceipts', { ids }, Receipts);
    return new Map(Object.entries(data));
  }

  async #post<S extends z.ZodType>(path: string, body: unknown, schema: S): Promise<z.output<S>> {
    let response: Response;
    try {
      response = await this.fetchFn(`${ENDPOINT}/${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.accessToken}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new PushUnavailableError('no answer');
    }
    const parsed = response.ok ? schema.safeParse(await response.json().catch(() => null)) : null;
    if (!parsed?.success) throw new PushUnavailableError(`http ${response.status}`);
    return parsed.data;
  }
}

/** Local development: nothing leaves the machine, the log says how many would have gone out. */
class LogOnlySender implements PushSender {
  send(messages: readonly PushMessage[]): Promise<PushStatus[]> {
    log('info', { event: 'push_mocked', count: messages.length });
    return Promise.resolve(messages.map(() => ({ status: 'ok' })));
  }
  receipts(): Promise<ReadonlyMap<string, PushStatus>> {
    return Promise.resolve(new Map());
  }
}

/** Until the author has set EXPO_ACCESS_TOKEN: every attempt leaves a warning, none an error. */
class DisabledSender implements PushSender {
  send(messages: readonly PushMessage[]): Promise<PushStatus[]> {
    log('warn', { event: 'push_disabled', reason: 'EXPO_ACCESS_TOKEN is not set', count: messages.length });
    return Promise.resolve(messages.map(() => ({ status: 'ok' })));
  }
  receipts(): Promise<ReadonlyMap<string, PushStatus>> {
    return Promise.resolve(new Map());
  }
}

const Config = z.object({
  APP_ENV: z.enum(['development', 'preview', 'production']),
  EXPO_ACCESS_TOKEN: z.string().optional(),
});

export function createPushSender(env: object, fetchFn?: FetchFn): PushSender {
  const { APP_ENV, EXPO_ACCESS_TOKEN } = Config.parse(env);
  if (APP_ENV === 'development') return new LogOnlySender();
  return EXPO_ACCESS_TOKEN ? new ExpoPushSender(EXPO_ACCESS_TOKEN, fetchFn) : new DisabledSender();
}
