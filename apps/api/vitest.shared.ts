/**
 * Test bindings that override `vars` and `.dev.vars`, so tests never depend on
 * a developer's local secrets. Every value is a test-only placeholder.
 */
export const TEST_BINDINGS = {
  APP_ENV: 'development',
  PUBLIC_API_URL: 'http://localhost:8787',
  BETTER_AUTH_URL: 'http://localhost:8787',
  AI_MODE: 'mock',
  // The local database keeps the submits of every earlier run of the day; tests of the cap set their own.
  AI_DAILY_CAP: '1000000',
  EMAIL_MODE: 'log-redacted',
  // The app's two return addresses (architecture.md § 10.3): Android build and an Expo Go dev server.
  ALLOWED_APP_REDIRECTS: 'solecheck://auth,exp://192.168.1.10:8081/--/auth',
  // A fictional OAuth client: Google itself is mocked in the tests.
  GOOGLE_CLIENT_ID: 'test-only-client.apps.googleusercontent.com',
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

/**
 * Miniflare would hand a sent message to the Worker's queue handler at once,
 * in the middle of a test. These consumers only wait, so a message stays in
 * the queue and a test runs the handler itself with a batch it made.
 */
const PARKED = { maxBatchSize: 100, maxBatchTimeout: 60 };
export const TEST_QUEUE_CONSUMERS = {
  'ai-checks': PARKED,
  'ai-checks-dlq': PARKED,
  notifications: PARKED,
};
