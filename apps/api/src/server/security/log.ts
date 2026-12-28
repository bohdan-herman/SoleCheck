import { createMiddleware } from 'hono/factory';
import { routePath } from 'hono/route';
import type { AppEnv } from '../../env.ts';

/**
 * Structured JSON logs for Workers Logs (architecture.md § 13.5). Privacy by
 * construction: only the fields below are ever written, anything else passed
 * in is dropped, and values must be primitives. There is no field for emails,
 * phones, names, addresses, IBANs, message texts, tokens, codes, tickets,
 * request bodies or raw IP addresses (only `ipHash`, a salted hash).
 */
const ALLOWED_FIELDS = new Set([
  'event',
  'requestId',
  'method',
  'route',
  'status',
  'durationMs',
  'userId',
  'role',
  'ipHash',
  'errorName',
  'errorCode',
  'queue',
  'count',
  'cron',
  'reason',
  'aiCheckId',
  'aiMode',
  'modelVersion',
  'attempt',
  'outcome',
  // Ids of Stripe say nothing about a person without access to the Stripe account.
  'paymentId',
  'paymentIntentId',
  'orderId',
  'eventType',
]);
const MAX_STRING = 120;

export type LogLevel = 'info' | 'warn' | 'error';
type LogValue = string | number | boolean;

/** One log line with only allow-listed primitive fields; long strings are cut. */
export function toLogLine(level: LogLevel, fields: Readonly<Record<string, unknown>>): string {
  const record: Record<string, LogValue> = { level };
  for (const [key, value] of Object.entries(fields)) {
    if (!ALLOWED_FIELDS.has(key)) continue;
    if (typeof value === 'string') record[key] = value.slice(0, MAX_STRING);
    else if ((typeof value === 'number' && Number.isFinite(value)) || typeof value === 'boolean') {
      record[key] = value;
    }
  }
  return JSON.stringify(record);
}

export function log(level: LogLevel, fields: Readonly<Record<string, unknown>>): void {
  const line = toLogLine(level, fields);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

/** One line per request: the route pattern (never the raw URL with ids), status and duration. */
export const requestLogger = createMiddleware<AppEnv>(async (c, next) => {
  const started = Date.now();
  await next();
  log('info', {
    event: 'request',
    requestId: c.get('requestId'),
    method: c.req.method,
    route: routePath(c, -1),
    status: c.res.status,
    durationMs: Date.now() - started,
    // A pseudonymous UUID and the role, once a route has authenticated the caller (§ 13.5).
    userId: c.get('auth')?.userId,
    role: c.get('auth')?.role,
  });
});
