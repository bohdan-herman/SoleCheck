import {
  ClientFrame,
  HEARTBEAT_SEC,
  PING_FRAME,
  PONG_FRAME,
  WS_CLOSE_UNAUTHORIZED,
  type ServerEvent,
} from '@solecheck/contracts';
import { DurableObject } from 'cloudflare:workers';
import { z } from 'zod';
import { log } from '../server/security/log.ts';
import { TICKET_TTL_MS, TicketClaims } from '../server/realtime/ticket.ts';

/** The Worker passes on what it has read from the ticket; nobody else can reach a Durable Object. */
export const CLAIMS_HEADER = 'x-solecheck-ticket-claims';

/** Three missed pings: the phone is out of reach, although nobody has closed the socket. */
const SILENT_AFTER_MS = 3 * HEARTBEAT_SEC * 1000;
/** More devices than anybody has; the oldest sockets give way. */
const MAX_SOCKETS = 20;
const MAX_FRAME_CHARS = 1024;
/** However long the session lasts: then the app has to prove with a new ticket that it still has one. */
export const MAX_SOCKET_AGE_MS = 24 * 60 * 60_000;

/** Longer than any ticket lives, with a margin for clocks that differ. */
const REMEMBER_MS = 2 * TICKET_TTL_MS;
const NONCE = 'nonce:';
const REVOKED = 'revoked:';
/** The moment of the last «sign out everywhere»: tickets from before it are worthless. */
const REVOKED_ALL = 'revoked-all';

const Attachment = z.object({
  connectedAt: z.number(),
  /** Nothing is sent from then on. */
  endsAt: z.number(),
});
type Attachment = z.infer<typeof Attachment>;

const sessionTag = (sessionId: string) => `session:${sessionId}`;
const send = (socket: WebSocket, event: ServerEvent) => {
  socket.send(JSON.stringify(event));
};

/**
 * One Durable Object per user holding the WebSockets of the user's devices
 * (architecture.md § 11, ADR-07). It hibernates between events, so nothing is
 * kept in memory: devices and sessions are tags of the sockets, used tickets
 * are in storage until they would have expired anyway. Events only pass
 * through, no text of a message is ever stored or logged here.
 */
export class UserHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING_FRAME, PONG_FRAME));
  }

  /** The upgrade, with the claims of a ticket whose signature the Worker has verified. */
  override async fetch(request: Request): Promise<Response> {
    const claims = TicketClaims.parse(JSON.parse(request.headers.get(CLAIMS_HEADER) ?? 'null'));
    if (!this.#redeem(claims)) return new Response(null, { status: 401 });
    await this.#scheduleForgetting();
    const { 0: client, 1: server } = new WebSocketPair();
    this.#makeRoomFor(claims.deviceId);
    this.ctx.acceptWebSocket(server, [claims.deviceId, sessionTag(claims.sessionId)]);
    const connectedAt = Date.now();
    const endsAt = Math.min(claims.sessionExpiresAt, connectedAt + MAX_SOCKET_AGE_MS);
    server.serializeAttachment({ connectedAt, endsAt } satisfies Attachment);
    send(server, {
      type: 'hello',
      data: { serverTime: new Date().toISOString(), heartbeatSec: HEARTBEAT_SEC },
    });
    log('info', { event: 'realtime_connected', count: this.#liveSockets().length });
    return new Response(null, { status: 101, webSocket: client });
  }

  /** The runtime completes the closing handshake by itself; this is only for the metrics (§ 13.5). */
  override webSocketClose(_socket: WebSocket, code: number): void {
    log('info', { event: 'realtime_disconnected', status: code, count: this.#liveSockets().length });
  }

  /** Sends to every device; says how many could be reached, so a push goes out only when it is 0. */
  deliver(events: readonly ServerEvent[]): number {
    const sockets = this.#liveSockets();
    for (const socket of sockets) for (const event of events) send(socket, event);
    return sockets.length;
  }

  /** Signing out: the device's sockets close, and a ticket issued just before no longer opens one. */
  async disconnectSession(sessionId: string): Promise<void> {
    this.ctx.storage.kv.put(`${REVOKED}${sessionId}`, Date.now());
    this.#revoke(this.ctx.getWebSockets(sessionTag(sessionId)));
    await this.#scheduleForgetting();
  }

  /** A changed or reset password. */
  async disconnectAll(): Promise<void> {
    this.ctx.storage.kv.put(REVOKED_ALL, Date.now());
    this.#revoke(this.ctx.getWebSockets());
    await this.#scheduleForgetting();
  }

  /** Pings never get here, the runtime answers them; anything else is not part of the protocol. */
  override webSocketMessage(socket: WebSocket, frame: string | ArrayBuffer): void {
    if (typeof frame !== 'string' || frame.length > MAX_FRAME_CHARS) {
      socket.close(1009, 'frame_too_large');
      return;
    }
    if (isPing(frame)) send(socket, { type: 'pong', data: {} });
    else send(socket, { type: 'error', data: { code: 'validation_failed', message: 'Neplatný rámec' } });
  }

  /** Forgets nonces and sign-outs that no unexpired ticket could collide with any more. */
  override async alarm(): Promise<void> {
    const { kv } = this.ctx.storage;
    const now = Date.now();
    let next: number | null = null;
    for (const [key, at] of kv.list<number>()) {
      const forgetAt = at + REMEMBER_MS;
      if (forgetAt <= now) kv.delete(key);
      else next = Math.min(next ?? forgetAt, forgetAt);
    }
    if (next !== null) await this.ctx.storage.setAlarm(next);
  }

  /** Whoever stores something calls this afterwards; an alarm already set comes back for the rest by itself. */
  async #scheduleForgetting(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.setAlarm(Date.now() + REMEMBER_MS);
    }
  }

  /** True once per ticket. No `await` in here: that is what makes it atomic. */
  #redeem({ nonce, sessionId, sessionExpiresAt, issuedAt, expiresAt }: TicketClaims): boolean {
    const { kv } = this.ctx.storage;
    const now = Date.now();
    if (Math.min(expiresAt, sessionExpiresAt) <= now || kv.get(`${NONCE}${nonce}`) !== undefined)
      return false;
    if (kv.get(`${REVOKED}${sessionId}`) !== undefined) return false;
    if (issuedAt <= (kv.get<number>(REVOKED_ALL) ?? 0)) return false;
    kv.put(`${NONCE}${nonce}`, now);
    return true;
  }

  /** One socket per device: a reconnecting phone replaces the one it has lost. */
  #makeRoomFor(deviceId: string): void {
    for (const socket of this.ctx.getWebSockets(deviceId)) socket.close(1000, 'replaced');
    const others = this.#liveSockets().sort(
      (a, b) => attachmentOf(a).connectedAt - attachmentOf(b).connectedAt,
    );
    for (const socket of others.slice(0, Math.max(0, others.length - MAX_SOCKETS + 1))) {
      socket.close(1000, 'replaced');
    }
  }

  /**
   * Whom an event may go to. The rest closes here, before anything is sent and
   * without waking up for it earlier: the app comes back with a new ticket and
   * loads what it has missed (§ 11.2), unless its session is really over.
   */
  #liveSockets(): WebSocket[] {
    const now = Date.now();
    const open = this.ctx.getWebSockets().filter(({ readyState }) => readyState === WebSocket.OPEN);
    return open.filter((socket) => {
      const { connectedAt, endsAt } = attachmentOf(socket);
      if (endsAt <= now) {
        socket.close(WS_CLOSE_UNAUTHORIZED, 'ticket_needed');
        return false;
      }
      const heard = this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? connectedAt;
      if (now - heard < SILENT_AFTER_MS) return true;
      socket.close(1001, 'silent');
      return false;
    });
  }

  #revoke(sockets: readonly WebSocket[]): void {
    for (const socket of sockets) socket.close(WS_CLOSE_UNAUTHORIZED, 'session_revoked');
  }
}

function attachmentOf(socket: WebSocket): Attachment {
  return Attachment.parse(socket.deserializeAttachment());
}

function isPing(frame: string): boolean {
  try {
    return ClientFrame.safeParse(JSON.parse(frame)).success;
  } catch {
    return false;
  }
}
