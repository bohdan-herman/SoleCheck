/**
 * Setup file of every API test: nothing here may reach a service outside,
 * with any key. A test that needs Stripe, Google or Expo replaces `fetch`
 * itself; whatever it forgets fails here instead of going out. Assigned, not
 * spied on, so that `vi.restoreAllMocks()` comes back to this one.
 */
const realFetch = globalThis.fetch.bind(globalThis);
const LOCAL_HOSTS = ['localhost', '127.0.0.1', 'example.com'];

globalThis.fetch = (input, init) => {
  const { hostname } = new URL(input instanceof Request ? input.url : String(input));
  if (LOCAL_HOSTS.includes(hostname)) return realFetch(input, init);
  return Promise.reject(new TypeError(`tests must not call ${hostname}`));
};
