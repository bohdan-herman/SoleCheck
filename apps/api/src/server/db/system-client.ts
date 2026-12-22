import type { AppPrismaClient } from './client.ts';
import { withSystemContext, type Tx } from './request-context.ts';

/**
 * The models Better Auth reads and writes (architecture.md § 5.2), by Prisma
 * client property. `users` has FORCE ROW LEVEL SECURITY, and Better Auth looks
 * up sessions and users before anyone is known, so its adapter works as the
 * system (decided in M0, docs/spikes/m0.md report). Every other model is out
 * of its reach.
 */
const AUTH_MODELS = new Set(['user', 'authSession', 'authAccount', 'authVerification']);

type ModelDelegate = Record<string, (args: unknown) => Promise<unknown>>;

/** Prisma model delegates are not indexable by a runtime string in their types. */
function delegate(tx: Tx, model: string): ModelDelegate {
  return (tx as unknown as Record<string, ModelDelegate>)[model] ?? {};
}

/**
 * A stand-in for the Prisma client, handed only to Better Auth's Prisma
 * adapter. The adapter calls `client[model][operation](args)` and
 * `client.$transaction(fn)`; each runs in its own system transaction
 * (`app.actor = 'system'`, transaction-local), and a Better Auth transaction
 * runs entirely inside one. Nothing else of the client is exposed except the
 * data model the adapter's schema check reads.
 */
export function systemScopedClient(prisma: AppPrismaClient): object {
  const models = new Map<string, ModelDelegate>();
  const modelProxy = (model: string): ModelDelegate => {
    const existing = models.get(model);
    if (existing) return existing;
    const proxy = new Proxy<ModelDelegate>(
      {},
      {
        get: (_target, operation) => {
          if (typeof operation !== 'string') return undefined;
          return (args: unknown) =>
            withSystemContext(prisma, (tx) => {
              const run = delegate(tx, model)[operation];
              if (!run) throw new Error(`unknown Prisma operation ${model}.${operation}`);
              return run(args);
            });
        },
      },
    );
    models.set(model, proxy);
    return proxy;
  };

  return new Proxy(
    {},
    {
      get: (_target, property) => {
        if (property === '$transaction') {
          return <T>(fn: (tx: Tx) => Promise<T>) => withSystemContext(prisma, fn);
        }
        if (property === '_runtimeDataModel') return Reflect.get(prisma, property) as unknown;
        if (typeof property === 'string' && AUTH_MODELS.has(property)) return modelProxy(property);
        return undefined;
      },
    },
  );
}
