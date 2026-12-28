import {
  ChangePasswordInput,
  ExchangeInput,
  ForgotPasswordInput,
  GoogleStartQuery,
  LoginInput,
  LogoutInput,
  RegisterInput,
  ResetPasswordInput,
  VerifyEmailInput,
} from '@solecheck/contracts';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env.ts';
import { login, logout, register, type ClientInfo } from '../server/auth/accounts.ts';
import {
  confirmEmailVerification,
  forgotPassword,
  requestEmailVerification,
  resetPassword,
} from '../server/auth/codes.ts';
import { authOf, requireAuth } from '../server/auth/context.ts';
import {
  completeGoogleSignIn,
  exchangeCode,
  startGoogleSignIn,
  type Redirect,
} from '../server/auth/google-bridge.ts';
import { changePassword } from '../server/auth/password-change.ts';
import { parseInput, parseJsonBody } from '../server/http/validate.ts';
import { ApiError } from '../server/security/errors.ts';
import { clientIp } from '../server/security/client-ip.ts';
import { apiRateLimit, authRateLimit } from '../server/security/rate-limit.ts';

function clientOf(c: Context<AppEnv>): ClientInfo {
  return { ip: clientIp(c), userAgent: c.req.header('user-agent') };
}

/**
 * The Google steps run in the system browser, not in the app: a failure there
 * is a small Czech page (api.yaml: «HTML-страница с ошибкой»), not JSON.
 */
function browserErrorPage(c: Context<AppEnv>, error: unknown): Response {
  if (!(error instanceof ApiError) || error.status !== 400) throw error;
  return c.html(
    '<!doctype html><html lang="cs"><meta charset="utf-8"><title>SoleCheck</title>' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<h1>Přihlášení přes Google se nezdařilo.</h1><p>Vraťte se do aplikace SoleCheck a zkuste to znovu.</p>',
    400,
  );
}

function redirectTo(c: Context<AppEnv>, redirect: Redirect): Response {
  for (const cookie of redirect.setCookies) c.header('Set-Cookie', cookie, { append: true });
  return c.redirect(redirect.location, 302);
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
  .post('/logout', requireAuth, apiRateLimit, async (c) => {
    const input = await parseJsonBody(c, LogoutInput, { optional: true });
    await logout(c.get('services'), authOf(c), input);
    return c.body(null, 204);
  })
  .post('/email/verify/request', authRateLimit, requireAuth, async (c) => {
    await requestEmailVerification(c.get('services'), authOf(c));
    return c.body(null, 202);
  })
  .post('/email/verify/confirm', authRateLimit, requireAuth, async (c) => {
    const { code } = await parseJsonBody(c, VerifyEmailInput);
    return c.json(await confirmEmailVerification(c.get('services'), authOf(c), code));
  })
  .post('/password/forgot', authRateLimit, async (c) => {
    const { email } = await parseJsonBody(c, ForgotPasswordInput);
    await forgotPassword(c.get('services'), email);
    return c.body(null, 202);
  })
  .post('/password/reset', authRateLimit, async (c) => {
    const input = await parseJsonBody(c, ResetPasswordInput);
    await resetPassword(c.get('services'), input);
    return c.body(null, 204);
  })
  .post('/password/change', authRateLimit, requireAuth, async (c) => {
    const input = await parseJsonBody(c, ChangePasswordInput);
    await changePassword(c.get('services'), authOf(c), input);
    return c.body(null, 204);
  })
  .get('/google/start', authRateLimit, async (c) => {
    try {
      const query = parseInput(GoogleStartQuery, c.req.query());
      return redirectTo(c, await startGoogleSignIn(c.get('services'), query));
    } catch (error) {
      return browserErrorPage(c, error);
    }
  })
  // One sign-in with Google is four requests; only its beginning and its end are counted by RL_AUTH.
  .get('/google/complete', apiRateLimit, async (c) => {
    try {
      const state = c.req.query('state') ?? '';
      const result = await completeGoogleSignIn(
        c.get('services'),
        { state, error: c.req.query('error') },
        c.req.header('cookie'),
      );
      return redirectTo(c, result);
    } catch (error) {
      return browserErrorPage(c, error);
    }
  })
  .post('/exchange', authRateLimit, async (c) => {
    const input = await parseJsonBody(c, ExchangeInput);
    return c.json(await exchangeCode(c.get('services'), input));
  });
