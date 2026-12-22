import { z } from 'zod';
import type { AiConfig } from './config.ts';
import type { ChatMessage, ClaimedProduct } from './prompt.ts';
import { AI_CHECK_JSON_SCHEMA } from './schema.ts';

/** architecture.md § 9.1. */
export const MODEL_TIMEOUT_MS = 45_000;
const TEMPERATURE = 0.1;
const MAX_TOKENS = 1200;

/** One call of a vision model; the answer is untrusted and still to be parsed. */
export type VisionModel = (messages: ChatMessage[], product: ClaimedProduct) => Promise<unknown>;

export class ModelTimeoutError extends Error {
  override readonly name = 'ModelTimeoutError';
}

/** Ends after `ms` even when the platform ignores the abort signal. */
async function withTimeout<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new ModelTimeoutError('model timeout'));
      controller.abort();
    }, ms);
  });
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const WorkersAiResult = z.object({ response: z.unknown() });

export function workersAiModel(
  ai: Pick<Ai, 'run'>,
  modelId: string,
  timeoutMs = MODEL_TIMEOUT_MS,
): VisionModel {
  return async (messages) => {
    const result = await withTimeout(timeoutMs, (signal) =>
      ai.run(
        modelId,
        {
          messages,
          temperature: TEMPERATURE,
          max_tokens: MAX_TOKENS,
          guided_json: AI_CHECK_JSON_SCHEMA,
        },
        { signal },
      ),
    );
    return WorkersAiResult.parse(result).response;
  };
}

/**
 * AI_MODE=mock, for development and tests only (config.ts refuses it
 * elsewhere): a fixed good answer that looks at nothing. To see the manual
 * review locally, set AI_REVIEW_THRESHOLD_PCT=100.
 */
export const mockModel: VisionModel = (_messages, { sku }) =>
  Promise.resolve({
    authenticity_pct: 96,
    condition_score: 8,
    verdict: 'ok',
    defects: [{ code: 'toe_crease', label_cs: 'Lehce pomačkaná špička', angle: 'toe', severity: 'minor' }],
    angle_checks: ['side', 'toe', 'heel', 'sole', 'label', 'box'].map((angle) => ({
      angle,
      status: 'ok',
      note_cs: '',
    })),
    label_sku_read: sku,
    summary_cs: 'Vývojová ukázka: fotky nikdo nekontroloval.',
  });

export function createVisionModel(env: Pick<Env, 'AI'>, { mode, modelId }: AiConfig): VisionModel {
  return mode === 'mock' ? mockModel : workersAiModel(env.AI, modelId);
}
