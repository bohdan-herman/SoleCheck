/**
 * Guard for scripts that change data on a development database with the
 * OWNER connection (plan.md M1.2 `dev:verify-email`). Deny by default: the
 * database must be the local Docker Postgres or a host the author listed in
 * DEV_DATABASE_HOSTS (the Neon `dev` branch endpoint), and APP_ENV must not
 * be production. The production branch's host is never listed, so a
 * production DATABASE_URL is refused even if APP_ENV is wrong.
 */
export class DevDatabaseRefused extends Error {
  override readonly name = 'DevDatabaseRefused';
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export type DevDatabaseEnv = {
  APP_ENV?: string | undefined;
  DATABASE_URL?: string | undefined;
  DEV_DATABASE_HOSTS?: string | undefined;
};

/** The connection string to use, or DevDatabaseRefused (never echoing the URL, it holds a password). */
export function devDatabaseUrl(env: DevDatabaseEnv): string {
  if (env.APP_ENV === 'production') throw new DevDatabaseRefused('refused: APP_ENV is production');
  if (!env.DATABASE_URL) throw new DevDatabaseRefused('refused: DATABASE_URL is not set (see .env.example)');
  let host: string;
  try {
    host = new URL(env.DATABASE_URL).hostname.toLowerCase();
  } catch {
    throw new DevDatabaseRefused('refused: DATABASE_URL is not a valid URL');
  }
  const allowed = (env.DEV_DATABASE_HOSTS ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
  if (!LOOPBACK.has(host) && !allowed.includes(host)) {
    throw new DevDatabaseRefused('refused: DATABASE_URL is not a development database (DEV_DATABASE_HOSTS)');
  }
  return env.DATABASE_URL;
}
