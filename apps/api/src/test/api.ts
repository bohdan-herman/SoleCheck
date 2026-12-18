import { exports } from 'cloudflare:workers';

export const BASE_URL = 'http://localhost:8787';

/** A request through the Worker's real `fetch` entry point (all middleware, inside workerd). */
export function callApi(path: string, init?: RequestInit): Promise<Response> {
  return exports.default.fetch(new Request(`${BASE_URL}${path}`, init));
}
