import type { UserRole } from '@solecheck/contracts';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../../env.ts';
import { ApiError } from '../security/errors.ts';
import { authOf, type AuthContext } from './context.ts';

/**
 * Application-layer authorisation, the primary guard (architecture.md § 10.4,
 * ADR-06). Deny by default: an action not listed here is allowed to nobody.
 * Ownership (`owner`, `participant`, `buyer`, `seller`) is enforced by each
 * service in the query itself (`WHERE … AND seller_id = $actor`), so a foreign
 * resource answers 404 like a missing one; this table covers who may attempt
 * an action at all. Blocks M2–M7 add their actions here.
 */
type Rule = { roles: readonly UserRole[]; verifiedEmail: boolean };

const EVERY_USER: readonly UserRole[] = ['customer', 'admin'];

export const POLICIES = {
  'me.read': { roles: EVERY_USER, verifiedEmail: false },
  'me.update': { roles: EVERY_USER, verifiedEmail: false },
  'me.delete': { roles: EVERY_USER, verifiedEmail: false },
  // Selling, chat and checkout need a confirmed e-mail (§ 10.2, design.md A6).
  'listing.create': { roles: EVERY_USER, verifiedEmail: true },
  'listing.submit': { roles: EVERY_USER, verifiedEmail: true },
  // Editing, photos, withdrawing and deleting: api.yaml documents no 403 there.
  'listing.manage': { roles: EVERY_USER, verifiedEmail: false },
  // Reading one's conversations, photos for them and reports: api.yaml documents no 403 there.
  'conversation.use': { roles: EVERY_USER, verifiedEmail: false },
  'conversation.create': { roles: EVERY_USER, verifiedEmail: true },
  'message.send': { roles: EVERY_USER, verifiedEmail: true },
  'realtime.connect': { roles: EVERY_USER, verifiedEmail: false },
  'checkout.create': { roles: EVERY_USER, verifiedEmail: true },
  // api.yaml documents no 403 there: whoever has a payment had a confirmed e-mail when it was made.
  'payment.manage': { roles: EVERY_USER, verifiedEmail: false },
  // Nor here: the two sides of an order are checked in the query.
  'order.manage': { roles: EVERY_USER, verifiedEmail: false },
  // Nor here: a wallet is always the caller's own.
  'wallet.use': { roles: EVERY_USER, verifiedEmail: false },
  'admin.access': { roles: ['admin'], verifiedEmail: false },
} as const satisfies Record<string, Rule>;

export type Action = keyof typeof POLICIES;

/** Throws 403 `forbidden` or `email_not_verified` unless the caller may attempt `action`. */
export function authorize(ctx: AuthContext, action: Action): void {
  // Widened on purpose: an action that is not in the table must still be refused at runtime.
  const rule = (POLICIES as Readonly<Record<string, Rule | undefined>>)[action];
  if (!rule || !rule.roles.includes(ctx.role)) throw new ApiError(403, 'forbidden');
  if (rule.verifiedEmail && !ctx.emailVerified) throw new ApiError(403, 'email_not_verified');
}

/** Route guard after `requireAuth`. */
export function requirePolicy(action: Action) {
  return createMiddleware<AppEnv>(async (c, next) => {
    authorize(authOf(c), action);
    await next();
  });
}
