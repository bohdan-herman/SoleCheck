import { z } from 'zod';
import { ConfigError } from '../../config.ts';
import { ApiError } from '../security/errors.ts';

/**
 * Tickets for the WebSocket (architecture.md § 11.2). A URL ends up in places
 * a header does not, so instead of the session token it carries this: signed,
 * valid for a minute, and used once (UserHub remembers the nonce).
 */
export const TICKET_TTL_MS = 60_000;

export const TicketClaims = z.strictObject({
  userId: z.uuid(),
  deviceId: z.uuid(),
  /** What a sign-out closes: the API knows the session there, not the device. */
  sessionId: z.uuid(),
  /** When the session ends unless it is used again: the socket goes with it. */
  sessionExpiresAt: z.number().int(),
  nonce: z.uuid(),
  issuedAt: z.number().int(),
  expiresAt: z.number().int(),
});
export type TicketClaims = z.infer<typeof TicketClaims>;

const Config = z.object({ REALTIME_TICKET_SECRET: z.string().min(32) });

/** Only the name of a missing secret is ever reported, never its value. */
export function readTicketSecret(env: object): string {
  const parsed = Config.safeParse(env);
  if (!parsed.success) throw new ConfigError('invalid realtime configuration: REALTIME_TICKET_SECRET');
  return parsed.data.REALTIME_TICKET_SECRET;
}

const encoder = new TextEncoder();

function hmacKey(secret: string, usage: 'sign' | 'verify'): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    usage,
  ]);
}

export async function issueTicket(
  secret: string,
  {
    userId,
    deviceId,
    sessionId,
    sessionExpiresAt,
  }: Pick<TicketClaims, 'userId' | 'deviceId' | 'sessionId' | 'sessionExpiresAt'>,
  now = Date.now(),
): Promise<{ ticket: string; expiresAt: Date }> {
  const claims: TicketClaims = {
    userId,
    deviceId,
    sessionId,
    sessionExpiresAt,
    nonce: crypto.randomUUID(),
    issuedAt: now,
    expiresAt: now + TICKET_TTL_MS,
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), encoder.encode(payload));
  return {
    ticket: `${payload}.${Buffer.from(signature).toString('base64url')}`,
    expiresAt: new Date(claims.expiresAt),
  };
}

export function invalidTicket(): ApiError {
  return new ApiError(401, 'invalid_ticket');
}

/** What a genuine, unexpired ticket says; whether it was used already only UserHub knows. */
export async function readTicket(
  secret: string,
  ticket: string | undefined,
  now = Date.now(),
): Promise<TicketClaims> {
  const [payload, signature, ...rest] = (ticket ?? '').split('.');
  if (!payload || !signature || rest.length > 0) throw invalidTicket();
  // `verify` compares in constant time.
  const isGenuine = await crypto.subtle.verify(
    'HMAC',
    await hmacKey(secret, 'verify'),
    Buffer.from(signature, 'base64url'),
    encoder.encode(payload),
  );
  if (!isGenuine) throw invalidTicket();
  const claims = TicketClaims.parse(JSON.parse(Buffer.from(payload, 'base64url').toString()));
  if (claims.expiresAt <= now) throw invalidTicket();
  return claims;
}
