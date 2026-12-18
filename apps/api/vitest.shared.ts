/**
 * Test bindings that override `vars` and `.dev.vars`, so tests never depend on
 * a developer's local secrets. Every value is a test-only placeholder.
 */
export const TEST_BINDINGS = {
  APP_ENV: 'development',
  PUBLIC_API_URL: 'http://localhost:8787',
  BETTER_AUTH_URL: 'http://localhost:8787',
  AI_MODE: 'mock',
  EMAIL_MODE: 'log-redacted',
  BETTER_AUTH_SECRET: 'test-only-better-auth-secret-0123456789abcdef',
  REALTIME_TICKET_SECRET: 'test-only-realtime-ticket-secret-0123456789',
  GOOGLE_CLIENT_SECRET: 'test-only-google-client-secret',
  STRIPE_SECRET_KEY: 'sk_test_only_placeholder',
  STRIPE_WEBHOOK_SECRET: 'whsec_test_only_placeholder',
  RESEND_API_KEY: 'test-only-resend-key',
  EXPO_ACCESS_TOKEN: 'test-only-expo-access-token',
  PAYOUT_DETAILS_KEY: 'dGVzdC1vbmx5LXBheW91dC1rZXktMzItYnl0ZXMhISE=',
  LOG_HASH_SALT: 'test-only-log-hash-salt',
} as const;
