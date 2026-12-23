import { RealtimeTicket, ServerEvent } from '@solecheck/contracts';
import { expect, vi } from 'vitest';
import { callApi } from './api.ts';
import { apiJson, randomIp } from './auth.ts';
import { bodyOf } from './chat.ts';

export async function ticketFor(token: string, deviceId: string = crypto.randomUUID()): Promise<string> {
  const res = await apiJson('/realtime/ticket', { deviceId }, { token });
  return RealtimeTicket.parse(await bodyOf(res, 'post', '/realtime/ticket')).ticket;
}

export const upgrade = (ticket: string, headers: Record<string, string> = { Upgrade: 'websocket' }) =>
  callApi(`/api/v1/realtime?ticket=${encodeURIComponent(ticket)}`, {
    headers: { 'cf-connecting-ip': randomIp(), ...headers },
  });

type EventOf<T extends ServerEvent['type']> = Extract<ServerEvent, { type: T }>;

/** A device with an open socket, remembering what it has been told. */
export type Device = {
  socket: WebSocket;
  events: ServerEvent[];
  close: { code: number; reason: string } | null;
  /** The data of the events of one type so far. */
  got<T extends ServerEvent['type']>(type: T): EventOf<T>['data'][];
};

export async function connect(token: string, deviceId?: string): Promise<Device> {
  const { status, webSocket: socket } = await upgrade(await ticketFor(token, deviceId));
  expect(status).toBe(101);
  if (!socket) throw new Error('no socket');
  const device: Device = {
    socket,
    events: [],
    close: null,
    got: <T extends ServerEvent['type']>(type: T) =>
      // The type of an event decides its data; TypeScript does not follow that through a type parameter.
      device.events.filter((event) => event.type === type).map(({ data }) => data as EventOf<T>['data']),
  };
  socket.addEventListener('message', ({ data }) => {
    // Every frame has to match the protocol.
    device.events.push(ServerEvent.parse(JSON.parse(String(data))));
  });
  socket.addEventListener('close', ({ code, reason }) => {
    device.close = { code, reason };
  });
  socket.accept();
  await eventually(() => {
    expect(device.got('hello')).toHaveLength(1);
  });
  return device;
}

/** Events come after the response they belong to. */
export const eventually = (check: () => void | Promise<void>) =>
  vi.waitFor(check, { timeout: 5_000, interval: 10 });
