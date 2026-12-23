import { PING_FRAME, ServerEvent, WS_CLOSE_UNAUTHORIZED, type RealtimeTicket } from '@solecheck/contracts';

const FIRST_DELAY_MS = 1_000;
const MAX_DELAY_MS = 30_000;
/** A connection that has not said hello by then is given up. */
const HELLO_TIMEOUT_MS = 10_000;
const NORMAL_CLOSE = 1000;

/** 1, 2, 4 … 30 s, of which half is random, so that a restarted server is not met by everybody at once. */
export function reconnectDelay(attempt: number, random: () => number = Math.random): number {
  const limit = Math.min(FIRST_DELAY_MS * 2 ** attempt, MAX_DELAY_MS);
  return limit / 2 + (limit / 2) * random();
}

/** Null for a frame this version does not know: a newer server may send more. */
export function parseEvent(data: unknown): ServerEvent | null {
  if (typeof data !== 'string') return null;
  try {
    return ServerEvent.safeParse(JSON.parse(data)).data ?? null;
  } catch {
    return null;
  }
}

type Options = {
  /** A new one for every attempt: a ticket works once and for a minute. */
  getTicket: () => Promise<RealtimeTicket>;
  onEvent: (event: ServerEvent) => void;
  /** True from the server's hello until the connection is lost. */
  onConnected: (connected: boolean) => void;
};

/**
 * The one WebSocket of the device (architecture.md § 11). It reconnects by
 * itself until closed; `open` again to start over, e.g. back in the foreground.
 */
export class RealtimeSocket {
  private socket: WebSocket | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private attempt = 0;
  private greeted = false;
  /** Whether anything has arrived since the last ping. */
  private alive = false;
  /** Grows with every open and close, so that an answer to an older attempt is ignored. */
  private generation = 0;

  constructor(private readonly options: Options) {}

  open(): void {
    this.close();
    this.attempt = 0;
    void this.connect();
  }

  close(): void {
    this.generation += 1;
    this.drop();
  }

  private async connect(): Promise<void> {
    const { generation } = this;
    let ticket: RealtimeTicket;
    try {
      ticket = await this.options.getTicket();
    } catch {
      // Offline, or the server is in trouble. An ended session closes this socket from outside.
      if (generation === this.generation) this.retry();
      return;
    }
    if (generation !== this.generation) return;
    const socket = new WebSocket(`${ticket.url}?ticket=${encodeURIComponent(ticket.ticket)}`);
    this.socket = socket;
    this.timer = setTimeout(() => {
      this.lost(socket);
    }, HELLO_TIMEOUT_MS);
    socket.onmessage = ({ data }: { data: unknown }) => {
      if (socket === this.socket) this.receive(data);
    };
    // An error is always followed by a close.
    socket.onclose = ({ code }: { code?: number | undefined }) => {
      this.lost(socket, code);
    };
  }

  private receive(data: unknown): void {
    this.alive = true;
    const event = parseEvent(data);
    if (event === null) return;
    if (event.type === 'hello') this.greet(event.data.heartbeatSec);
    this.options.onEvent(event);
  }

  private greet(heartbeatSec: number): void {
    this.stopTimers();
    this.attempt = 0;
    this.greeted = true;
    this.heartbeat = setInterval(() => {
      this.beat();
    }, heartbeatSec * 1_000);
    this.options.onConnected(true);
  }

  /** A phone that has changed networks may keep a dead socket open for minutes. */
  private beat(): void {
    const { socket } = this;
    if (!socket) return;
    if (!this.alive) {
      this.lost(socket);
      return;
    }
    this.alive = false;
    socket.send(PING_FRAME);
  }

  private lost(socket: WebSocket, code?: number): void {
    if (socket !== this.socket) return;
    const signedOutElsewhere = this.greeted && code === WS_CLOSE_UNAUTHORIZED;
    this.drop();
    // The next ticket tells at once whether the session still exists.
    if (signedOutElsewhere) void this.connect();
    else this.retry();
  }

  private retry(): void {
    this.timer = setTimeout(() => {
      void this.connect();
    }, reconnectDelay(this.attempt));
    this.attempt += 1;
  }

  private drop(): void {
    this.stopTimers();
    const { socket, greeted } = this;
    this.socket = null;
    this.greeted = false;
    socket?.close(NORMAL_CLOSE);
    if (greeted) this.options.onConnected(false);
  }

  private stopTimers(): void {
    if (this.timer) clearTimeout(this.timer);
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.timer = null;
    this.heartbeat = null;
  }
}
