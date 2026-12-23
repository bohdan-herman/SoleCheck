import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { PING_FRAME, type RealtimeTicket, type ServerEvent } from '@solecheck/contracts';
import { FakeSocket } from '../test/socket';
import { parseEvent, RealtimeSocket, reconnectDelay } from './socket';

const TICKET: RealtimeTicket = {
  ticket: 'a+b/c',
  url: 'wss://api.example.test/api/v1/realtime',
  expiresAt: '2026-12-22T12:00:00.000Z',
};

const getTicket = jest.fn<() => Promise<RealtimeTicket>>();
const onEvent = jest.fn<(event: ServerEvent) => void>();
const onConnected = jest.fn<(connected: boolean) => void>();
let socket: RealtimeSocket;

const settle = (ms = 0) => jest.advanceTimersByTimeAsync(ms);
/** Longer than any delay of the first attempt, shorter than any of the third. */
const FIRST_RETRY = 1_000;

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  FakeSocket.install();
  getTicket.mockResolvedValue(TICKET);
  socket = new RealtimeSocket({ getTicket, onEvent, onConnected });
});
afterEach(() => {
  socket.close();
  jest.useRealTimers();
});

describe('reconnectDelay', () => {
  it('doubles from 1 to 30 s, half of it random', () => {
    expect([0, 1, 2, 3, 4, 5, 50].map((attempt) => reconnectDelay(attempt, () => 1))).toEqual([
      1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000,
    ]);
    expect(reconnectDelay(0, () => 0)).toBe(500);
  });
});

describe('parseEvent', () => {
  it('takes only events it knows', () => {
    expect(parseEvent('{"type":"pong","data":{}}')).toEqual({ type: 'pong', data: {} });
    expect(parseEvent('{"type":"from the future","data":{}}')).toBeNull();
    expect(parseEvent('{"type":"message.created","data":{"id":1}}')).toBeNull();
    expect(parseEvent('not json')).toBeNull();
    expect(parseEvent(new ArrayBuffer(1))).toBeNull();
  });
});

describe('RealtimeSocket', () => {
  it('connects with a ticket and counts as connected after the hello', async () => {
    socket.open();
    await settle();
    expect(FakeSocket.last().url).toBe(`${TICKET.url}?ticket=a%2Bb%2Fc`);
    expect(onConnected).not.toHaveBeenCalled();
    FakeSocket.last().hello();
    expect(onConnected.mock.calls).toEqual([[true]]);
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'hello' }));
  });

  it('comes back after a loss, each time with a new ticket and a longer pause', async () => {
    socket.open();
    await settle();
    FakeSocket.last().hello();
    FakeSocket.last().drop();
    expect(onConnected).toHaveBeenLastCalledWith(false);
    expect(getTicket).toHaveBeenCalledTimes(1);
    await settle(FIRST_RETRY);
    expect(getTicket).toHaveBeenCalledTimes(2);
    expect(FakeSocket.opened).toHaveLength(2);
    // Lost before the hello: the second pause is between 1 and 2 s.
    FakeSocket.last().drop();
    await settle(999);
    expect(FakeSocket.opened).toHaveLength(2);
    await settle(1_001);
    expect(FakeSocket.opened).toHaveLength(3);
  });

  it('keeps trying while no ticket can be had', async () => {
    getTicket.mockRejectedValueOnce(new Error('offline'));
    socket.open();
    await settle();
    expect(FakeSocket.opened).toHaveLength(0);
    await settle(FIRST_RETRY);
    expect(FakeSocket.opened).toHaveLength(1);
  });

  it('asks for a new ticket at once when the server ends the session (4401), but only once', async () => {
    socket.open();
    await settle();
    FakeSocket.last().hello();
    FakeSocket.last().drop(4401);
    await settle();
    expect(getTicket).toHaveBeenCalledTimes(2);
    // The new ticket is refused as well: no storm of requests.
    FakeSocket.last().drop(4401);
    await settle();
    expect(getTicket).toHaveBeenCalledTimes(2);
    await settle(FIRST_RETRY);
    expect(getTicket).toHaveBeenCalledTimes(3);
  });

  it('pings every 30 s and gives up a connection that no longer answers', async () => {
    socket.open();
    await settle();
    const first = FakeSocket.last();
    first.hello();
    await settle(30_000);
    expect(first.sent).toEqual([PING_FRAME]);
    first.pong();
    await settle(30_000);
    expect(first.sent).toHaveLength(2);
    expect(first.closed).toBe(false);
    await settle(30_000);
    expect(first.closed).toBe(true);
    expect(onConnected).toHaveBeenLastCalledWith(false);
    await settle(FIRST_RETRY);
    expect(FakeSocket.opened).toHaveLength(2);
  });

  it('gives up a connection without a hello', async () => {
    socket.open();
    await settle();
    await settle(10_000);
    expect(FakeSocket.last().closed).toBe(true);
    await settle(FIRST_RETRY);
    expect(FakeSocket.opened).toHaveLength(2);
  });

  it('stays closed, also when the ticket comes only then', async () => {
    socket.open();
    socket.close();
    await settle(60_000);
    expect(FakeSocket.opened).toHaveLength(0);
    socket.open();
    await settle();
    FakeSocket.last().hello();
    socket.close();
    expect(FakeSocket.last().closed).toBe(true);
    FakeSocket.last().drop();
    await settle(60_000);
    expect(FakeSocket.opened).toHaveLength(1);
  });
});
