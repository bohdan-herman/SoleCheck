import type { HealthResponse } from '@solecheck/contracts';
import { Hono } from 'hono';
import pkg from '../../package.json' with { type: 'json' };
import type { AppEnv } from '../env.ts';

/** `GET /api/v1/health` (operationId `health`): liveness without touching the database, and so without a limit. */
export const healthRoutes = new Hono<AppEnv>().get('/', (c) => {
  const body: HealthResponse = { status: 'ok', env: c.get('config').APP_ENV, version: pkg.version };
  return c.json(body);
});
