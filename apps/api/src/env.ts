import type { RuntimeConfig } from './config.ts';
import type { AuthContext } from './server/auth/context.ts';
import type { RequestServices } from './server/services.ts';

/** Hono environment of the Worker: Cloudflare bindings plus per-request variables. */
export type AppEnv = {
  Bindings: Env;
  Variables: {
    requestId: string;
    config: RuntimeConfig;
    services: RequestServices;
    /** Set by `requireAuth`, and by `optionalAuth` when the caller is signed in. */
    auth: AuthContext | undefined;
  };
};
