import { TERMS_VERSION } from '@solecheck/domain';
import type { AppPrismaClient } from '../server/db/client.ts';
import { withSystemContext } from '../server/db/request-context.ts';

/**
 * Fictional rows for integration tests, written in the system context (as the
 * Queue, webhook and Cron do), so they work with RLS on. Emails use the
 * reserved `example.test` domain; every call makes unique values.
 */
export function createUser(prisma: AppPrismaClient, role: 'customer' | 'admin' = 'customer') {
  return withSystemContext(prisma, (tx) =>
    tx.user.create({
      data: {
        email: `user-${crypto.randomUUID()}@example.test`,
        name: 'Testovací Uživatel',
        role,
        termsAcceptedAt: new Date(),
        termsVersion: TERMS_VERSION,
      },
    }),
  );
}

export function createProduct(prisma: AppPrismaClient) {
  return withSystemContext(prisma, (tx) =>
    tx.product.create({
      data: {
        brand: 'Nike',
        model: 'Dunk Low',
        colorway: 'Test',
        primaryColor: 'black',
        category: 'lifestyle',
        gender: 'unisex',
        sku: `T${crypto.randomUUID().replaceAll('-', '').slice(0, 20).toUpperCase()}`,
      },
    }),
  );
}
