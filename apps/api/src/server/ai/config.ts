import { z } from 'zod';
import { ConfigError } from '../../config.ts';
import { MOCK_MODEL_ID, modelVersionOf } from './models.ts';
import { isKnownPrompt } from './prompt.ts';

/**
 * Settings of the AI check (architecture.md § 9, § 14.1), read by the submit
 * route and the queue consumer. A mistake here breaks selling loudly and
 * leaves the rest of the API alone.
 */
const AiConfigSchema = z
  .object({
    APP_ENV: z.enum(['development', 'preview', 'production']),
    AI_MODE: z.enum(['workers-ai', 'mock']),
    AI_MODEL_ID: z.string().min(1),
    AI_PROMPT_VERSION: z.string().refine(isKnownPrompt),
    AI_REVIEW_THRESHOLD_PCT: z.coerce.number().min(0).max(100),
    AI_DAILY_CAP: z.coerce.number().int().min(0).max(1_000_000),
  })
  // A mock that publishes listings as «Ověřeno AI» may exist on a developer's machine only.
  .refine((config) => config.AI_MODE !== 'mock' || config.APP_ENV === 'development', { path: ['AI_MODE'] });

export type AiConfig = {
  mode: 'workers-ai' | 'mock';
  modelId: string;
  modelVersion: string;
  promptVersion: string;
  thresholdPct: number;
  dailyCap: number;
};

export function readAiConfig(env: object): AiConfig {
  const parsed = AiConfigSchema.safeParse(env);
  if (!parsed.success) {
    const keys = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))].join(', ');
    throw new ConfigError(`invalid AI configuration: ${keys}`);
  }
  const config = parsed.data;
  const modelId = config.AI_MODE === 'mock' ? MOCK_MODEL_ID : config.AI_MODEL_ID;
  return {
    mode: config.AI_MODE,
    modelId,
    modelVersion: modelVersionOf(modelId, config.AI_PROMPT_VERSION),
    promptVersion: config.AI_PROMPT_VERSION,
    thresholdPct: config.AI_REVIEW_THRESHOLD_PCT,
    dailyCap: config.AI_DAILY_CAP,
  };
}
