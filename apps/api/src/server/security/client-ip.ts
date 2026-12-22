import type { Context } from 'hono';

/**
 * Cloudflare sets `CF-Connecting-IP` at the edge; a client cannot forge it on
 * a deployed Worker. Locally and in tests it may be missing.
 */
export function clientIp(c: Context): string {
  return c.req.header('cf-connecting-ip') ?? 'unknown';
}

/**
 * Salted SHA-256 of an IP address (architecture.md § 13.5): the only form an
 * IP is ever stored (`auth_sessions.ip_hash`) or logged in.
 */
export async function hashIp(ip: string, salt: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${ip}`));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
