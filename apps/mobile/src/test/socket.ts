import { PONG_FRAME, type ServerEvent } from '@solecheck/contracts';

/** A stand-in for the global WebSocket: the test plays the server. */
export class FakeSocket {
  static opened: FakeSocket[] = [];

  static install(): void {
    FakeSocket.opened = [];
    globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
  }

  /** The newest one. */
  static last(): FakeSocket {
    const socket = FakeSocket.opened.at(-1);
    if (!socket) throw new Error('no socket has been opened');
    return socket;
  }

  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code?: number }) => void) | null = null;
  readonly sent: string[] = [];
  /** The app has closed it. */
  closed = false;

  constructor(readonly url: string) {
    FakeSocket.opened.push(this);
  }

  send(frame: string): void {
    this.sent.push(frame);
  }

  close(): void {
    this.closed = true;
  }

  receive(event: ServerEvent): void {
    this.onmessage?.({ data: JSON.stringify(event) });
  }

  pong(): void {
    this.onmessage?.({ data: PONG_FRAME });
  }

  hello(): void {
    this.receive({ type: 'hello', data: { serverTime: new Date().toISOString(), heartbeatSec: 30 } });
  }

  /** The server, or the network, has ended it. */
  drop(code = 1006): void {
    this.onclose?.({ code });
  }
}
