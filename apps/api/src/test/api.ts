import { exports } from 'cloudflare:workers';

export const BASE_URL = 'http://localhost:8787';

/** A request through the Worker's real `fetch` entry point (all middleware, inside workerd). */
export function callApi(path: string, init?: RequestInit): Promise<Response> {
  return exports.default.fetch(new Request(`${BASE_URL}${path}`, init));
}

/** `a=1&b=2&b=3`: a list repeats its key, as api.yaml's `explode: true` wants. */
export function queryString(params: Readonly<Record<string, string | readonly string[]>>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const item of typeof value === 'string' ? [value] : value) search.append(key, item);
  }
  return search.toString();
}
