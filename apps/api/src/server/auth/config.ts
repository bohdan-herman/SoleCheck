import { z } from 'zod';
import { ConfigError } from '../../config.ts';

/**
 * Settings and secrets of the auth module (architecture.md § 14.1), validated
 * when an auth route first needs them, so a missing secret breaks sign-in with
 * a 500 and never `/health`. Only key names reach the error, never values.
 */
const commaList = z.string().transform((raw) =>
  raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0),
);

const AuthConfigSchema = z.object({
  APP_ENV: z.enum(['development', 'preview', 'production']),
  BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }).transform((url) => url.replace(/\/+$/, '')),
  BETTER_AUTH_SECRET: z.string().min(32),
  ALLOWED_APP_REDIRECTS: commaList,
  /** Empty until the author creates the Google OAuth client; the Google flow then answers `oauth_failed`. */
  GOOGLE_CLIENT_ID: z.string(),
  GOOGLE_CLIENT_SECRET: z.string(),
  EMAIL_MODE: z.enum(['resend', 'log-redacted']),
  EMAIL_FROM: z.string().min(3),
  RESEND_API_KEY: z.string(),
  LOG_HASH_SALT: z.string().min(1),
});

export type AuthConfig = z.infer<typeof AuthConfigSchema>;

export function readAuthConfig(env: object): AuthConfig {
  const parsed = AuthConfigSchema.safeParse(env);
  if (!parsed.success) {
    const keys = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))].join(', ');
    throw new ConfigError(`invalid auth configuration: ${keys}`);
  }
  const config = parsed.data;
  // Resend without a key would fail every mail silently; fail loudly at the first auth request instead.
  if (config.EMAIL_MODE === 'resend' && config.RESEND_API_KEY.length === 0) {
    throw new ConfigError('invalid auth configuration: RESEND_API_KEY');
  }
  return config;
}

export function googleConfigured(config: AuthConfig): boolean {
  return config.GOOGLE_CLIENT_ID.length > 0 && config.GOOGLE_CLIENT_SECRET.length > 0;
}
