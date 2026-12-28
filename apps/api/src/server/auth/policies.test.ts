import { describe, expect, it } from 'vitest';
import { ApiError } from '../security/errors.ts';
import type { AuthContext } from './context.ts';
import { authorize, POLICIES, type Action } from './policies.ts';

function caller(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    userId: '0193f0a0-0000-7000-8000-00000000000a',
    role: 'customer',
    email: 'jana@example.test',
    emailVerified: true,
    sessionId: '0193f0a0-0000-7000-8000-0000000000aa',
    sessionExpiresAt: new Date(),
    sessionToken: 'token',
    ...overrides,
  };
}

function codeOf(ctx: AuthContext, action: Action): string | null {
  try {
    authorize(ctx, action);
    return null;
  } catch (error) {
    if (error instanceof ApiError) return `${error.status} ${error.code}`;
    throw error;
  }
}

describe('authorize (architecture.md § 10.4)', () => {
  it('lets a verified customer sell, chat and check out', () => {
    for (const action of [
      'listing.create',
      'conversation.create',
      'message.send',
      'checkout.create',
    ] as const) {
      expect(codeOf(caller(), action)).toBeNull();
    }
  });

  it('sends an unverified e-mail to the A6 gate: 403 email_not_verified', () => {
    for (const action of [
      'listing.create',
      'conversation.create',
      'message.send',
      'checkout.create',
    ] as const) {
      expect(codeOf(caller({ emailVerified: false }), action)).toBe('403 email_not_verified');
    }
    expect(codeOf(caller({ emailVerified: false }), 'me.update')).toBeNull();
  });

  it('keeps administration to admins', () => {
    expect(codeOf(caller(), 'admin.access')).toBe('403 forbidden');
    expect(codeOf(caller({ role: 'admin' }), 'admin.access')).toBeNull();
  });

  it('denies an action that is not in the table', () => {
    expect(codeOf(caller({ role: 'admin' }), 'payout.approve' as Action)).toBe('403 forbidden');
  });

  it('lists every action with at least one role', () => {
    for (const rule of Object.values(POLICIES)) expect(rule.roles.length).toBeGreaterThan(0);
  });
});
