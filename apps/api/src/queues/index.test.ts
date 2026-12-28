import {
  createMessageBatch,
  createExecutionContext,
  createScheduledController,
  getQueueResult,
} from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../index.ts';

/** SEC-008 in review-m8.md: outside of `fetch` nobody catches what is thrown but Cloudflare, which logs all of it. */
afterEach(() => {
  vi.restoreAllMocks();
});

function catchErrors(): unknown[] {
  const lines: unknown[] = [];
  vi.spyOn(console, 'error').mockImplementation((line) => lines.push(JSON.parse(String(line))));
  return lines;
}

const broken = { ...env, WALLET_HOLD_DAYS: 'jana@example.test' } as unknown as Env;
const failure = { level: 'error', errorName: 'ConfigError', errorCode: 'WALLET_HOLD_DAYS' };

describe('a wrong configuration', () => {
  it.each(['ai-checks', 'ai-checks-dlq', 'notifications-preview'])(
    'keeps the messages of %s and logs only its class and code',
    async (queue) => {
      const lines = catchErrors();
      const messages = ['a', 'b'].map((id) => ({ id, timestamp: new Date(), attempts: 1, body: {} }));
      const batch = createMessageBatch(queue, messages);
      await worker.queue(batch, broken);
      const { explicitAcks, retryBatch } = await getQueueResult(batch, createExecutionContext());
      expect(explicitAcks).toEqual([]);
      expect(retryBatch.retry).toBe(true);
      expect(lines).toEqual([{ ...failure, event: 'queue_failed', queue, count: 2 }]);
    },
  );

  it('fails a run of the Cron in the same way', async () => {
    const lines = catchErrors();
    await worker.scheduled(createScheduledController({ cron: '*/5 * * * *' }), broken);
    expect(lines).toEqual([{ ...failure, event: 'cron_failed' }]);
  });
});
