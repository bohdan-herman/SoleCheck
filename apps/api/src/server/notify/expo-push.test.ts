import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPushSender, ExpoPushSender, PushUnavailableError, type PushMessage } from './expo-push.ts';

const TOKEN = 'ExponentPushToken[unit-test-device]';
const message: PushMessage = {
  to: TOKEN,
  title: 'Nová zpráva od Tom',
  data: { type: 'message.created', conversationId: crypto.randomUUID() },
};
const json = (body: unknown, status = 200) => Promise.resolve(Response.json(body, { status }));

afterEach(() => {
  vi.restoreAllMocks();
});

function logged(): () => string {
  const lines: string[] = [];
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void lines.push(args.join(' ')));
  }
  return () => lines.join('\n');
}

describe('Expo Push', () => {
  it('sends the messages with the access token and returns the answers', async () => {
    const fetchFn = vi.fn((_url: string, _init: RequestInit) =>
      json({ data: [{ status: 'ok', id: 'ticket-1' }] }),
    );
    expect(await new ExpoPushSender('secret', fetchFn).send([message])).toEqual([
      { status: 'ok', id: 'ticket-1' },
    ]);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe('https://exp.host/--/api/v2/push/send');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer secret');
    expect(JSON.parse(init?.body as string)).toEqual([
      { ...message, sound: 'default', priority: 'high', channelId: 'default' },
    ]);
  });

  it.each([
    ['an error of the server', () => json({}, 503)],
    ['too many requests', () => json({ errors: [{ code: 'RATE_LIMITED' }] }, 429)],
    ['something that is not its answer', () => json({ hello: 1 })],
    ['answers for other messages', () => json({ data: [] })],
    ['no answer', () => Promise.reject(new TypeError(`fetch failed for ${TOKEN}`))],
  ])('may be tried again after %s, without repeating the token', async (_, answer) => {
    const failure: unknown = await new ExpoPushSender('secret', answer)
      .send([message])
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(PushUnavailableError);
    expect(String(failure)).not.toContain(TOKEN);
  });

  it('asks for receipts by ticket', async () => {
    const receipt = { status: 'error', message: TOKEN, details: { error: 'DeviceNotRegistered' } };
    const sender = new ExpoPushSender('secret', () => json({ data: { 'ticket-1': receipt } }));
    const receipts = await sender.receipts(['ticket-1', 'ticket-2']);
    expect([...receipts.keys()]).toEqual(['ticket-1']);
    // The message of the error is dropped on the way in, it repeats the token.
    expect(JSON.stringify([...receipts.values()])).not.toContain(TOKEN);
  });
});

describe('which sender', () => {
  const noNetwork = vi.fn(() => Promise.reject(new Error('no request may leave')));

  it('is a mock in development, whatever the token', async () => {
    const lines = logged();
    const sender = createPushSender({ APP_ENV: 'development', EXPO_ACCESS_TOKEN: 'secret' }, noNetwork);
    expect(await sender.send([message])).toEqual([{ status: 'ok' }]);
    expect(lines()).toContain('push_mocked');
    expect(lines()).not.toContain(TOKEN);
  });

  it.each([{}, { EXPO_ACCESS_TOKEN: '' }])('is off without the access token, visibly', async (secrets) => {
    const lines = logged();
    const sender = createPushSender({ APP_ENV: 'production', ...secrets }, noNetwork);
    expect(await sender.send([message])).toEqual([{ status: 'ok' }]);
    expect((await sender.receipts(['x'])).size).toBe(0);
    expect(lines()).toContain('push_disabled');
    expect(lines()).not.toContain(TOKEN);
    expect(lines()).not.toContain('Tom');
  });

  it('is Expo otherwise', () => {
    expect(createPushSender({ APP_ENV: 'preview', EXPO_ACCESS_TOKEN: 'secret' })).toBeInstanceOf(
      ExpoPushSender,
    );
    expect(noNetwork).not.toHaveBeenCalled();
  });
});
