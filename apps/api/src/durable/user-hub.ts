import { DurableObject } from 'cloudflare:workers';

/**
 * One Durable Object per user holding the WebSockets of the user's devices
 * (architecture.md § 11, ADR-07). Declared now so the binding and its
 * migration exist from the first deploy; the WebSocket hub arrives in M4.3.
 */
export class UserHub extends DurableObject<Env> {}
