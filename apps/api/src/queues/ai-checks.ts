import { giveUpCheck, runAiCheck } from '../server/ai/check.ts';
import { readAiConfig } from '../server/ai/config.ts';
import { createVisionModel } from '../server/ai/model-client.ts';
import { AiCheckMessage } from '../server/ai/queue-message.ts';
import { errorFields } from '../server/security/error-code.ts';
import { log } from '../server/security/log.ts';
import { RequestServices } from '../server/services.ts';

/** For errors outside a check itself, e.g. the database being away. */
const CRASH_RETRY_SECONDS = 30;

type Handler = (message: AiCheckMessage) => Promise<{ retryAfterSeconds: number | null }>;

async function eachMessage(batch: MessageBatch, handle: Handler): Promise<void> {
  for (const message of batch.messages) {
    const parsed = AiCheckMessage.safeParse(message.body);
    if (!parsed.success) {
      // Trying again would not make it valid.
      log('error', { event: 'queue_message_invalid', queue: batch.queue });
      message.ack();
      continue;
    }
    try {
      const { retryAfterSeconds } = await handle(parsed.data);
      if (retryAfterSeconds === null) message.ack();
      else message.retry({ delaySeconds: retryAfterSeconds });
    } catch (error) {
      log('error', {
        event: 'queue_message_failed',
        queue: batch.queue,
        aiCheckId: parsed.data.aiCheckId,
        ...errorFields(error),
      });
      message.retry({ delaySeconds: CRASH_RETRY_SECONDS });
    }
  }
}

async function withServices(env: Env, run: (services: RequestServices) => Promise<void>): Promise<void> {
  const services = new RequestServices(env);
  try {
    await run(services);
  } finally {
    await services.dispose();
  }
}

/** Queue `ai-checks`. A wrong AI configuration throws here, before any check is touched (§ 9.1). */
export async function consumeAiChecks(batch: MessageBatch, env: Env): Promise<void> {
  const config = readAiConfig(env);
  const model = createVisionModel(env, config);
  await withServices(env, ({ prisma, delivery }) =>
    eachMessage(batch, (message) =>
      runAiCheck({ prisma, delivery, bucket: env.MEDIA, model, config }, message),
    ),
  );
}

/** Its dead letters: whatever went wrong, a person decides. */
export async function consumeDeadAiChecks(batch: MessageBatch, env: Env): Promise<void> {
  await withServices(env, ({ delivery }) =>
    eachMessage(batch, async (message) => {
      await giveUpCheck(delivery, message);
      return { retryAfterSeconds: null };
    }),
  );
}
