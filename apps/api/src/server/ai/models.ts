import { ConfigError } from '../../config.ts';

/** Short codes of the models a check may run on; a new model gets a line here after its measurements (§ 9.1). */
const MODEL_CODES: Readonly<Record<string, string>> = {
  '@cf/mistralai/mistral-small-3.1-24b-instruct': 'ms31',
};

/** `ai_checks.model_id` and code of the local stand-in: its rows must never pass for a real check. */
export const MOCK_MODEL_ID = 'mock';

/** `ai_checks.model_version` is varchar(20). */
const MAX_LENGTH = 20;

/** «ms31-p1»: what produced a result, model and prompt together (architecture.md § 9.1). */
export function modelVersionOf(modelId: string, promptVersion: string): string {
  const code = modelId === MOCK_MODEL_ID ? MOCK_MODEL_ID : MODEL_CODES[modelId];
  // No silent fallback: results of an unknown model could not be compared or explained later.
  if (code === undefined) throw new ConfigError('invalid AI configuration: AI_MODEL_ID');
  const version = `${code}-${promptVersion}`;
  if (version.length > MAX_LENGTH) throw new ConfigError('invalid AI configuration: AI_PROMPT_VERSION');
  return version;
}
