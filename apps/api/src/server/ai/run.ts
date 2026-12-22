import type { AiCheckOutput } from '@solecheck/contracts';
import type { VisionModel } from './model-client.ts';
import { checkMessages, repairMessages, type AnglePhoto, type ClaimedProduct } from './prompt.ts';
import { parseAnswer } from './schema.ts';

export class InvalidAnswerError extends Error {
  override readonly name = 'InvalidAnswerError';
}

/** Enough of a wrong answer to repair it, without paying for a runaway one twice. */
const MAX_REPAIR_ECHO = 4_000;

function asText(answer: unknown): string {
  return (typeof answer === 'string' ? answer : JSON.stringify(answer ?? null)).slice(0, MAX_REPAIR_ECHO);
}

/**
 * Asks the model and returns a valid answer. An invalid one gets a single
 * repair call; a timeout or a platform error does not (§ 9.2), it is thrown
 * for the queue to try again later. `onCall` counts what is paid for.
 */
export async function askModel(
  model: VisionModel,
  promptVersion: string,
  product: ClaimedProduct,
  photos: readonly AnglePhoto[],
  onCall: () => void,
): Promise<AiCheckOutput> {
  const messages = checkMessages(promptVersion, product, photos);
  onCall();
  const answer = await model(messages, product);
  const first = parseAnswer(answer);
  if (first.ok) return first.output;
  onCall();
  const repaired = parseAnswer(await model(repairMessages(messages, asText(answer), first.problem), product));
  if (repaired.ok) return repaired.output;
  throw new InvalidAnswerError('the model did not answer with the schema');
}
