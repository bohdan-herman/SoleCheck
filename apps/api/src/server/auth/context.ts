import { UserRole } from '@solecheck/contracts';
import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { AppEnv } from '../../env.ts';
import type { RequestActor, UserActor } from '../db/request-context.ts';
import { ApiError, errorResponse } from '../security/errors.ts';
import type { Auth } from './better-auth.ts';

/** Who is calling, after the session was verified on the server (architecture.md § 10.1). */
export type AuthContext = {
  userId: string;
  role: UserRole;
  email: string;
  emailVerified: boolean;
  sessionId: string;
  sessionExpiresAt: Date;
  /** Raw session token (never logged); identifies the current session, e.g. to keep it on a password change. */
  sessionToken: string;
};

const SessionUser = z.object({
  id: z.uuid(),
  email: z.string(),
  emailVerified: z.boolean(),
  role: UserRole,
});
const SessionRow = z.object({ id: z.uuid(), token: z.string(), expiresAt: z.date() });

/**
 * Resolves `Authorization: Bearer <signed token>` through Better Auth: the
 * signature is checked, the session must exist and be unexpired, and the
 * sliding expiry moves at most once a day. Only the Authorization header is
 * passed on, so a browser cookie can never authenticate an API call. The role
 * comes from the users row of this very request, never from the token.
 */
export async function resolveAuthContext(
  auth: Auth,
  authorization: string | undefined,
): Promise<AuthContext | null> {
  if (!authorization) return null;
  const result = await auth.api.getSession({ headers: new Headers({ authorization }) });
  if (!result) return null;
  const user = SessionUser.safeParse(result.user);
  const session = SessionRow.safeParse(result.session);
  if (!user.success || !session.success) return null;
  return {
    userId: user.data.id,
    role: user.data.role,
    email: user.data.email,
    emailVerified: user.data.emailVerified,
    sessionId: session.data.id,
    sessionExpiresAt: session.data.expiresAt,
    sessionToken: session.data.token,
  };
}

/**
 * The caller once more, straight from the database: for what outlives the
 * request, when much may have happened since `requireAuth`, for instance while
 * a slow body was being read. 401 when the session has ended in the meantime.
 */
export async function authAgain(c: Context<AppEnv>): Promise<AuthContext> {
  const ctx = await resolveAuthContext(c.get('services').auth, c.req.header('authorization'));
  if (!ctx) throw new ApiError(401, 'unauthenticated');
  return ctx;
}

/** 401 `unauthenticated` without a valid session; sets `c.var.auth` otherwise. */
export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const ctx = await resolveAuthContext(c.get('services').auth, c.req.header('authorization'));
  if (!ctx) return errorResponse(c, 401, 'unauthenticated');
  c.set('auth', ctx);
  await next();
  return undefined;
});

/**
 * For routes open to everyone where a token only changes what is visible.
 * A missing, expired or revoked token means a guest, not a 401 (api.yaml
 * documents none on these operations).
 */
export const optionalAuth = createMiddleware<AppEnv>(async (c, next) => {
  const authorization = c.req.header('authorization');
  if (authorization) {
    c.set('auth', (await resolveAuthContext(c.get('services').auth, authorization)) ?? undefined);
  }
  await next();
});

/** The caller of a route behind `optionalAuth`: the database actor and whether they are an admin. */
export function visitorOf(c: { get(key: 'auth'): AuthContext | undefined }): {
  actor: RequestActor;
  isAdmin: boolean;
} {
  const ctx = c.get('auth');
  return { actor: ctx ? actorOf(ctx) : { kind: 'anonymous' }, isAdmin: ctx?.role === 'admin' };
}

/** The signed-in caller of a route behind `requireAuth`. */
export function authOf(c: { get(key: 'auth'): AuthContext | undefined }): AuthContext {
  const ctx = c.get('auth');
  if (!ctx) throw new Error('requireAuth must run before this handler');
  return ctx;
}

/** The database actor for RLS (architecture.md § 10.4). */
export function actorOf(ctx: AuthContext): UserActor {
  return { kind: 'user', userId: ctx.userId, role: ctx.role };
}
