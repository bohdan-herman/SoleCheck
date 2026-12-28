import type { Context } from 'hono';

/**
 * Cloudflare sets `CF-Connecting-IP` at the edge; a client cannot forge it on
 * a deployed Worker. Locally and in tests it may be missing.
 */
export function clientIp(c: Context): string {
  return c.req.header('cf-connecting-ip') ?? 'unknown';
}

/** `a:b::c` as its eight groups; the URL parser has checked and normalised it before. */
function groupsOf(ipv6: string): string[] {
  const [head = '', tail] = ipv6.split('::');
  const [before, after] = [head, tail ?? ''].map((part) => part.split(':').filter(Boolean));
  const known = [...(before ?? []), ...(after ?? [])];
  const zeros = Array.from({ length: 8 - known.length }, () => '0');
  return [...(before ?? []), ...zeros, ...(after ?? [])];
}

/**
 * Whom an address belongs to, for counting requests: one customer has a whole
 * /64 of IPv6 and may take a new address for each request. An IPv4 address
 * written as IPv6 (`::ffff:192.0.2.1`) is that IPv4 address, not a part of one
 * network shared by the whole IPv4 internet.
 */
export function networkOf(ip: string): string {
  if (!ip.includes(':') || !URL.canParse(`http://[${ip}]`)) return ip;
  const groups = groupsOf(new URL(`http://[${ip}]`).hostname.slice(1, -1));
  if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') {
    const bytes = groups.slice(6).flatMap((group) => {
      const value = Number.parseInt(group, 16);
      return [value >> 8, value & 0xff];
    });
    return bytes.join('.');
  }
  return `${groups.slice(0, 4).join(':')}::/64`;
}

/**
 * Salted SHA-256 of an IP address (architecture.md § 13.5): the only form an
 * IP is ever stored (`auth_sessions.ip_hash`) or logged in.
 */
export async function hashIp(ip: string, salt: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${ip}`));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
