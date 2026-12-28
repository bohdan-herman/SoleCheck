import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:workers';
import type { AppPrismaClient } from '../db/client.ts';
import { errorCodeOf } from '../security/error-code.ts';
import { createAuth } from './better-auth.ts';
import { readAuthConfig } from './config.ts';
import { signSessionToken } from './tokens.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a database that fails under Better Auth', () => {
  it('is logged with the code of its error and nothing else of it', async () => {
    const failure = Object.assign(new Error('jana@example.test'), { code: 'P2028' });
    const prisma = {
      $transaction: () => Promise.reject(failure),
    } as unknown as AppPrismaClient;
    const config = readAuthConfig(env);
    const auth = createAuth(prisma, config, { send: () => Promise.resolve('sent') }, () => undefined);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const headers = new Headers({
      authorization: `Bearer ${await signSessionToken('session-token-value', config.BETTER_AUTH_SECRET)}`,
    });

    const error: unknown = await auth.api.getSession({ headers }).catch((thrown: unknown) => thrown);

    expect(errorCodeOf(error)).toBe('FAILED_TO_GET_SESSION<P2028');
    expect(logged.mock.calls).toEqual([
      ['{"level":"error","event":"auth_library","reason":"error","errorCode":"P2028"}'],
    ]);
  });
});
