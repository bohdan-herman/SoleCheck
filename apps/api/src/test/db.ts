import { env } from 'cloudflare:workers';
import { createPrismaClient, type AppPrismaClient } from '../server/db/client.ts';

/**
 * A client over the local Hyperdrive binding (Docker Postgres as
 * solecheck_app). `max: 1` pins every query to one pooled connection, so a
 * test can prove what the next transaction on the SAME connection sees.
 */
export function testPrisma(max = 1): AppPrismaClient {
  return createPrismaClient(env.HYPERDRIVE.connectionString, max);
}

/**
 * The owner of the local Docker database (public values of docker-compose.yml),
 * for what `solecheck_app` may not do, such as ANALYZE. A superuser there: RLS
 * does not hold it, so tests `set local role solecheck_app` before looking.
 */
export function ownerPrisma(): AppPrismaClient {
  return createPrismaClient(
    'postgresql://solecheck_owner:solecheck_owner_local@127.0.0.1:56532/solecheck',
    1,
  );
}
