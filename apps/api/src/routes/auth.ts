import { LoginInput, LogoutInput, RegisterInput } from '@solecheck/contracts';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env.ts';
import { login, logout, register, type ClientInfo } from '../server/auth/accounts.ts';
import { authOf, requireAuth } from '../server/auth/context.ts';
import { parseJsonBody } from '../server/http/validate.ts';
import { clientIp } from '../server/security/client-ip.ts';
import { authRateLimit } from '../server/security/rate-limit.ts';

function clientOf(c: Context<AppEnv>): ClientInfo {
  return { ip: clientIp(c), userAgent: c.req.header('user-agent') };
}

/** `/api/v1/auth/*` (api.yaml tag `auth`, architecture.md § 10). Thin: parse → limit → service → DTO. */
export const authRoutes = new Hono<AppEnv>()
  .post('/register', authRateLimit, async (c) => {
    const input = await parseJsonBody(c, RegisterInput);
    return c.json(await register(c.get('services'), clientOf(c), input), 201);
  })
  .post('/login', authRateLimit, async (c) => {
    const input = await parseJsonBody(c, LoginInput);
    return c.json(await login(c.get('services'), clientOf(c), input));
  })
  .post('/logout', requireAuth, async (c) => {
    const input = await parseJsonBody(c, LogoutInput, { optional: true });
    await logout(c.get('services'), authOf(c), input);
    return c.body(null, 204);
  });
