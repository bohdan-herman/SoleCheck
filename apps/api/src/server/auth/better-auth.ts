import { TERMS_VERSION } from '@solecheck/domain';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { bearer } from 'better-auth/plugins/bearer';
import type { AppPrismaClient } from '../db/client.ts';
import { systemScopedClient } from '../db/system-client.ts';
import { passwordResetCodeMail, verificationCodeMail } from '../notify/mail-templates.ts';
import type { Mailer } from '../notify/mailer.ts';
import { hashIp } from '../security/client-ip.ts';
import { errorCodeOf } from '../security/error-code.ts';
import { log } from '../security/log.ts';
import { googleConfigured, type AuthConfig } from './config.ts';
import { refuseOtherThanConfirmed } from './google-confirmation.ts';
import { hmacBase64Url } from './tokens.ts';

const DAY_SECONDS = 24 * 60 * 60;
/** § 10.1; prolonged at most once a day. */
export const SESSION_TTL_SECONDS = 30 * DAY_SECONDS;
/**
 * A session made by the callback of Google, until the app picks it up at
 * `/auth/exchange` (§ 10.3): one that nobody comes for ends by itself.
 */
const UNCLAIMED_SESSION_TTL_MS = 10 * 60_000;

/** design.md A3: codes are 6 digits, valid 15 minutes, 5 attempts (architecture.md § 10.2). */
export const OTP_TTL_SECONDS = 15 * 60;
export const OTP_ALLOWED_ATTEMPTS = 5;

/** Better Auth's routes are not public: only the Google callback is mounted (§ 10.1). */
export const BETTER_AUTH_BASE_PATH = '/api/auth';

/** The endpoint of Better Auth behind `/api/auth/callback/google`, by its pattern. */
const GOOGLE_CALLBACK_ENDPOINT = '/callback/:id';

/** Google tokens are not kept after sign-in (§ 5.2): every write of an account row drops them. */
const NO_PROVIDER_TOKENS = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
};

/** The address Google vouched for (or not) in this request's callback; never logged or stored. */
export type GoogleIdentity = { email: string; emailVerified: boolean };

/**
 * Better Auth (ADR-05) for one request: Workers cannot share a database client
 * between requests, so the instance is built per request around that request's
 * Prisma client. Its adapter runs as the system (see `systemScopedClient`).
 */
export function createAuth(
  prisma: AppPrismaClient,
  config: AuthConfig,
  mailer: Mailer,
  onGoogleIdentity: (identity: GoogleIdentity) => void,
) {
  // The library's messages can quote an e-mail (e.g. a sign-up for an existing
  // address); only the level and the codes of an error reach our allow-list logger.
  const logLevel = (level: string, _message: string, ...details: unknown[]) => {
    if (level !== 'error' && level !== 'warn') return;
    const errorCode = details.map(errorCodeOf).find((code) => code !== undefined);
    log(level, { event: 'auth_library', reason: level, errorCode });
  };

  return betterAuth({
    appName: 'SoleCheck',
    baseURL: config.BETTER_AUTH_URL,
    basePath: BETTER_AUTH_BASE_PATH,
    secret: config.BETTER_AUTH_SECRET,
    database: prismaAdapter(systemScopedClient(prisma), { provider: 'postgresql', transaction: true }),
    user: {
      validateUserInfo: refuseOtherThanConfirmed,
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
      expiresIn: SESSION_TTL_SECONDS,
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
    // Otherwise the router of the library writes the whole error to the console, past our logger;
    // `handleGoogleCallback` catches it.
    onAPIError: { throw: true },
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
            // Changes nothing in the profile. The library reports every refused link with one
            // code, so the bridge needs the address to tell the reasons apart.
            mapProfileToUser: (profile) => {
              onGoogleIdentity({ email: profile.email, emailVerified: profile.email_verified });
              return {};
            },
          },
        }
      : {},
    plugins: [
      // Signed bearer tokens only: a copy of auth_sessions alone cannot be replayed.
      bearer({ requireSignature: true }),
      emailOTP({
        otpLength: 6,
        expiresIn: OTP_TTL_SECONDS,
        allowedAttempts: OTP_ALLOWED_ATTEMPTS,
        // Keyed hash: a leaked table does not give away 6-digit codes by brute force.
        storeOTP: { hash: (otp) => hmacBase64Url(config.BETTER_AUTH_SECRET, `email-otp:${otp}`) },
        sendVerificationOnSignUp: false, // the facade sends it, after the mail quota check
        async sendVerificationOTP({ email, otp, type }) {
          const mail = type === 'forget-password' ? passwordResetCodeMail(otp) : verificationCodeMail(otp);
          await mailer.send({ ...mail, to: email });
        },
      }),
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
          before: async (session, endpoint) => ({
            data: {
              ...session,
              ...(endpoint?.path === GOOGLE_CALLBACK_ENDPOINT
                ? { expiresAt: new Date(Date.now() + UNCLAIMED_SESSION_TTL_MS) }
                : {}),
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
