/**
 * Where the load test may go (architecture.md § 13.2: only `solecheck-preview`).
 * A list of what is allowed, not of what is forbidden: an address nobody has
 * thought of is refused as well. No `URL` here, k6 does not have it.
 */
const PREVIEW = /^https:\/\/solecheck-preview\.[a-z0-9-]+\.workers\.dev$/;
const LOCAL = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/;

/** The address without a slash at the end, or an error. */
export function allowedTarget(value) {
  const address = String(value ?? '').replace(/\/$/, '');
  if (!PREVIEW.test(address) && !LOCAL.test(address)) {
    throw new Error('BASE_URL must be https://solecheck-preview.<subdomain>.workers.dev or http://localhost');
  }
  return address;
}

/** The WebSocket address from `POST /realtime/ticket`: it has to be of the same Worker. */
export function allowedSocket(base, url) {
  const expected = `${base.replace(/^http/, 'ws')}/api/v1/realtime`;
  if (url !== expected) throw new Error('the ticket is for the WebSocket of another server');
  return expected;
}

/** The Worker's own word about where it runs, in case an address points somewhere else than its name says. */
export function assertTestEnvironment({ env }, { stripePublishableKeyHint }) {
  if (env !== 'preview' && env !== 'development') throw new Error('refused: this is not a test environment');
  if (stripePublishableKeyHint !== 'pk_test') throw new Error('refused: Stripe is not in test mode');
}
