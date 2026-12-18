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
