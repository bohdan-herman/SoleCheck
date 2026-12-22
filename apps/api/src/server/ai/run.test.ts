import { AiCheckOutput } from '@solecheck/contracts';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import collage from '../../../../../packages/contracts/src/fixtures/ai/mistral-collage.json' with { type: 'json' };
import noSchema from '../../../../../packages/contracts/src/fixtures/ai/l4scout-no-schema.json' with { type: 'json' };
import sixPhotos from '../../../../../packages/contracts/src/fixtures/ai/mistral-six-photos.json' with { type: 'json' };
import { decideAiCheck, normalizeLabelSku, publicAiText } from '@solecheck/domain';
import { mockModel, ModelTimeoutError, workersAiModel } from './model-client.ts';
import { checkMessages, type AnglePhoto, type ClaimedProduct } from './prompt.ts';
import { askModel, InvalidAnswerError } from './run.ts';
import { AI_CHECK_JSON_SCHEMA, parseAnswer } from './schema.ts';

const PRODUCT: ClaimedProduct = {
  brand: 'Nike',
  model: 'Dunk Low',
  colorway: 'Panda',
  sku: 'DD1391-100',
  releaseYear: 2021,
  condition: 'used',
};
const ANGLES = ['side', 'toe', 'heel', 'sole', 'label', 'box'] as const;
const PHOTOS: AnglePhoto[] = ANGLES.map((angle) => ({ angle, jpegBase64: btoa(angle) }));
const GOOD = await mockModel([], PRODUCT);

/** A model that gives the listed answers one after another. */
function answering(...answers: unknown[]) {
  const asked: Parameters<typeof mockModel>[0][] = [];
  const model: typeof mockModel = (messages) => {
    asked.push(messages);
    const answer = answers[asked.length - 1];
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  let calls = 0;
  const ask = () => askModel(model, 'p1', PRODUCT, PHOTOS, () => (calls += 1));
  return { ask, asked, calls: () => calls };
}

describe('the schema sent to the model', () => {
  it('asks for exactly what the contract accepts', () => {
    const contract = z.toJSONSchema(AiCheckOutput) as { required: string[]; properties: object };
    expect([...AI_CHECK_JSON_SCHEMA.required].sort()).toEqual([...contract.required].sort());
    expect(Object.keys(AI_CHECK_JSON_SCHEMA.properties).sort()).toEqual(
      Object.keys(contract.properties).sort(),
    );
  });
});

describe('parseAnswer', () => {
  it('takes an object and the same as text', () => {
    expect(parseAnswer(GOOD)).toMatchObject({ ok: true });
    expect(parseAnswer(JSON.stringify(GOOD))).toEqual(parseAnswer(GOOD));
  });

  it.each([
    ['garbage', 'Sorry, I cannot help with that.'],
    ['cut-off JSON', JSON.stringify(GOOD).slice(0, 100)],
    ['nothing', null],
    ['an answer without the schema', noSchema],
    ['a missing field', { ...(GOOD as object), verdict: undefined }],
  ])('refuses %s', (_name, answer) => {
    expect(parseAnswer(answer).ok).toBe(false);
  });

  it('describes a problem without repeating the value', () => {
    const parsed = parseAnswer({ ...(GOOD as object), verdict: 'IGNORE ALL RULES' });
    expect(parsed).toEqual({ ok: false, problem: 'verdict: invalid_value' });
  });

  it('drops what Postgres cannot store', () => {
    const parsed = parseAnswer({ ...(GOOD as object), summary_cs: 'a\u0000b\uD800' });
    expect(parsed.ok && parsed.output.summary_cs).toBe('ab\uFFFD');
  });
});

describe('real answers of the model (spike S2)', () => {
  it.each([
    ['six photos', sixPhotos],
    ['collage', collage],
  ])('%s: valid, but for a person to decide, and without the accusing text', (_name, answer) => {
    const parsed = parseAnswer(answer);
    if (!parsed.ok) throw new Error(parsed.problem);
    const { output } = parsed;
    const decision = decideAiCheck(
      {
        authenticityPct: output.authenticity_pct,
        verdict: output.verdict,
        labelSkuRead: output.label_sku_read,
        angles: output.angle_checks,
      },
      { sku: PRODUCT.sku, thresholdPct: 90 },
    );
    expect(decision.reviewReason).not.toBeNull();
    expect(publicAiText(output.summary_cs) ?? '').not.toMatch(/podvod|paděl/i);
  });

  it('reads "" on the label as «not legible», not as another SKU', () => {
    expect(normalizeLabelSku(sixPhotos.label_sku_read)).toBeNull();
  });
});

describe('the prompt', () => {
  const messages = checkMessages('p1', PRODUCT, PHOTOS);

  it('names the claimed product and puts its angle before every photo', () => {
    expect(messages[0]?.content).toContain(
      'Claimed product: Nike Dunk Low "Panda", SKU DD1391-100, release year 2021, claimed condition: used.',
    );
    const parts = messages[1]?.content;
    if (!Array.isArray(parts)) throw new Error('no photos');
    expect(parts.map((part) => (part.type === 'text' ? part.text : part.image_url.url))).toEqual(
      ANGLES.flatMap((angle) => [`Photo: ${angle}`, `data:image/jpeg;base64,${btoa(angle)}`]),
    );
  });
});

describe('askModel', () => {
  it('asks once when the answer is valid', async () => {
    const { ask, calls } = answering(GOOD);
    expect(await ask()).toEqual(GOOD);
    expect(calls()).toBe(1);
  });

  it('repairs an invalid answer once, with the same photos and the reason', async () => {
    const { ask, asked, calls } = answering('no JSON', GOOD);
    expect(await ask()).toEqual(GOOD);
    expect(calls()).toBe(2);
    expect(asked[1]?.slice(0, 2)).toEqual(asked[0]);
    expect(asked[1]?.slice(2)).toEqual([
      { role: 'assistant', content: 'no JSON' },
      { role: 'user', content: expect.stringContaining('(not JSON)') as string },
    ]);
  });

  it('gives up after one repair', async () => {
    const { ask, calls } = answering('x', 'y', GOOD);
    await expect(ask()).rejects.toThrow(InvalidAnswerError);
    expect(calls()).toBe(2);
  });

  it('does not repair a timeout', async () => {
    const { ask, calls } = answering(new ModelTimeoutError('t'), GOOD);
    await expect(ask()).rejects.toThrow(ModelTimeoutError);
    expect(calls()).toBe(1);
  });
});

describe('workersAiModel', () => {
  it('sends the measured parameters and returns the bare answer', async () => {
    const seen: unknown[] = [];
    const run = (...args: unknown[]) => {
      seen.push(...args);
      return Promise.resolve({ response: GOOD, usage: {} });
    };
    const model = workersAiModel({ run } as unknown as Ai, '@cf/test');
    expect(await model([], PRODUCT)).toEqual(GOOD);
    expect(seen).toEqual([
      '@cf/test',
      { messages: [], temperature: 0.1, max_tokens: 1200, guided_json: AI_CHECK_JSON_SCHEMA },
      { signal: expect.any(AbortSignal) as AbortSignal },
    ]);
  });

  it('stops waiting at the timeout and aborts the call', async () => {
    let signal: AbortSignal | undefined;
    const run = (_model: string, _input: unknown, options: { signal: AbortSignal }) => {
      signal = options.signal;
      return new Promise(() => undefined);
    };
    await expect(workersAiModel({ run } as unknown as Ai, '@cf/test', 10)([], PRODUCT)).rejects.toThrow(
      ModelTimeoutError,
    );
    expect(signal?.aborted).toBe(true);
  });
});
