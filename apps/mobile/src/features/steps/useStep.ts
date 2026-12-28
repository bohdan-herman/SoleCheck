import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { ApiError } from '../../api/client';
import { errorNotice } from '../../api/error-notice';
import { useSession } from '../../auth/session';

type Code = ApiError['code'];
export type StepTexts = Partial<Record<Code, string>>;

type Options<Answer> = {
  /** The step has been taken: puts the answer where the screens read it. */
  onDone: (answer: Answer) => void;
  /** Has everything asked for again: what is on screen is not how things are. */
  refresh: () => void;
  /** Words for refusals after which this step makes no sense any more, e.g. somebody else was faster. */
  changed?: StepTexts;
  /** Words of the screen for refusals after which it may be tried again. */
  failed?: StepTexts;
  /** Of those, the ones that also say that things have moved. */
  unsettled?: readonly Code[];
};

type Step<Answer> = { request: unknown; send: (token: string, key: string) => Promise<Answer> };
export type StepResult =
  { outcome: 'done' } | { outcome: 'changed' | 'failed'; text: string; code: Code | null };

/**
 * Something that may happen only once: an order moved on, money sent. How it
 * went is for the caller to say. A second tap does nothing while the first one
 * is on its way (null), and the same step sent again after a lost answer keeps
 * its key, so the server answers it without doing it twice.
 */
export function useStep<Answer>({ onDone, refresh, changed, failed, unsettled = [] }: Options<Answer>) {
  const { withToken } = useSession();
  const [busy, setBusy] = useState(false);
  const isRunning = useRef(false);
  const attempt = useRef<{ request: string; key: string } | null>(null);

  async function run({ request, send }: Step<Answer>): Promise<StepResult | null> {
    if (isRunning.current) return null;
    isRunning.current = true;
    setBusy(true);
    const body = JSON.stringify(request);
    if (attempt.current?.request !== body) attempt.current = { request: body, key: randomUUID() };
    const { key } = attempt.current;
    try {
      onDone(await withToken((token) => send(token, key)));
      refresh();
      return { outcome: 'done' };
    } catch (error) {
      const code = error instanceof ApiError ? error.code : null;
      const gone = code === null ? undefined : changed?.[code];
      if (gone !== undefined) {
        refresh();
        return { outcome: 'changed', text: gone, code };
      }
      if (code !== null && unsettled.includes(code)) refresh();
      const text = (code === null ? undefined : failed?.[code]) ?? errorNotice(error).text;
      return { outcome: 'failed', text, code };
    } finally {
      isRunning.current = false;
      setBusy(false);
    }
  }

  return { busy, run };
}
