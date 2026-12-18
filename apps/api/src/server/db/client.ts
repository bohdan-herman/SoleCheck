import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client.ts';

/**
 * Workers cannot share sockets between requests, so every request (and every
 * queue batch or cron run) gets its own client over Hyperdrive — role
 * `solecheck_app`, ADR-04 — and closes it when done.
 */
export function createPrismaClient(connectionString: string, poolMax?: number) {
  const pool = poolMax === undefined ? { connectionString } : { connectionString, max: poolMax };
  return new PrismaClient({ adapter: new PrismaPg(pool) });
}

export type AppPrismaClient = ReturnType<typeof createPrismaClient>;
