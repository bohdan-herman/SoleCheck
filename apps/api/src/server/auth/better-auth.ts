import { TERMS_VERSION } from '@solecheck/domain';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { bearer } from 'better-auth/plugins/bearer';
import type { AppPrismaClient } from '../db/client.ts';
import { systemScopedClient } from '../db/system-client.ts';
import { hashIp } from '../security/client-ip.ts';
import { log } from '../security/log.ts';
import { googleConfigured, type AuthConfig } from './config.ts';

const DAY_SECONDS = 24 * 60 * 60;

/** Better Auth's routes are not public: only the Google callback is mounted (§ 10.1). */
export const BETTER_AUTH_BASE_PATH = '/api/auth';

/** Google tokens are not kept after sign-in (§ 5.2): every write of an account row drops them. */
const NO_PROVIDER_TOKENS = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
};

/**
 * Better Auth (ADR-05) for one request: Workers cannot share a database client
 * between requests, so the instance is built per request around that request's
 * Prisma client. Its adapter runs as the system (see `systemScopedClient`).
 */
export function createAuth(prisma: AppPrismaClient, config: AuthConfig) {
  // The library's messages can quote an e-mail (e.g. a sign-up for an existing
  // address); only the level reaches our allow-list logger.
  const logLevel = (level: string) => {
    if (level === 'error' || level === 'warn') log(level, { event: 'auth_library', reason: level });
  };

  return betterAuth({
    appName: 'SoleCheck',
    baseURL: config.BETTER_AUTH_URL,
    basePath: BETTER_AUTH_BASE_PATH,
    secret: config.BETTER_AUTH_SECRET,
    database: prismaAdapter(systemScopedClient(prisma), { provider: 'postgresql', transaction: true }),
    user: {
      fields: { image: 'imageUrl' },
      additionalFields: {
        // Read on every request for the AuthContext; written only by admins and scripts, never by input.
        role: { type: 'string', input: false, required: false },
        termsAcceptedAt: { type: 'date', input: false, required: false },
        termsVersion: { type: 'string', input: false, required: false },
      },
    },
    session: {
      modelName: 'authSession',
      fields: { ipAddress: 'ipHash' },
      expiresIn: 30 * DAY_SECONDS,
      updateAge: DAY_SECONDS, // sliding: extended at most once a day
      cookieCache: { enabled: false }, // a revoked session fails on the very next request
    },
    account: {
      modelName: 'authAccount',
      // Linking requires Google's email_verified and a verified local e-mail
      // (Better Auth defaults); Google is deliberately not a trusted provider,
      // which would skip the first check.
      accountLinking: { enabled: true },
      updateAccountOnSignIn: true,
      storeAccountCookie: false,
    },
    verification: { modelName: 'authVerification' },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      autoSignIn: true,
      requireEmailVerification: false, // unverified users may sign in and browse (§ 10.2)
      revokeSessionsOnPasswordReset: true,
    },
    socialProviders: googleConfigured(config)
      ? {
          google: {
            clientId: config.GOOGLE_CLIENT_ID,
            clientSecret: config.GOOGLE_CLIENT_SECRET,
            prompt: 'select_account',
          },
        }
      : {},
    plugins: [
      // Signed bearer tokens only: a copy of auth_sessions alone cannot be replayed.
      bearer({ requireSignature: true }),
    ],
    databaseHooks: {
      user: {
        create: {
          // Every new account (e-mail or Google) records the terms version in force (§ 5.1).
          before: (user) =>
            Promise.resolve({ data: { ...user, termsAcceptedAt: new Date(), termsVersion: TERMS_VERSION } }),
        },
      },
      session: {
        create: {
          before: async (session) => ({
            data: {
              ...session,
              ipAddress:
                typeof session.ipAddress === 'string' && session.ipAddress.length > 0
                  ? await hashIp(session.ipAddress, config.LOG_HASH_SALT)
                  : null,
            },
          }),
        },
      },
      account: {
        create: { before: (account) => Promise.resolve({ data: { ...account, ...NO_PROVIDER_TOKENS } }) },
        update: { before: (account) => Promise.resolve({ data: { ...account, ...NO_PROVIDER_TOKENS } }) },
      },
    },
    advanced: {
      database: { generateId: 'uuid' }, // uuidv7() from Postgres
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
    },
    // The RL_AUTH binding and the per-address mail quota limit instead (§ 13.3).
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    logger: { level: 'warn', log: logLevel },
  });
}

export type Auth = ReturnType<typeof createAuth>;
