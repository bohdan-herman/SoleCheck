import type { RuntimeConfig } from './config.ts';

/** Hono environment of the Worker: Cloudflare bindings plus per-request variables. */
export type AppEnv = {
  Bindings: Env;
  Variables: {
    requestId: string;
    config: RuntimeConfig;
  };
};
