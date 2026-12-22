import { AiAngle, AiCheckOutput, AiDefectCode, AiDefectSeverity } from '@solecheck/contracts';
import type { z } from 'zod';

const ANGLE = { enum: AiAngle.options };

/** `guided_json`, exactly the schema measured in spike S2 (architecture.md § 9.3). */
export const AI_CHECK_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'authenticity_pct',
    'condition_score',
    'verdict',
    'defects',
    'angle_checks',
    'label_sku_read',
    'summary_cs',
  ],
  properties: {
    authenticity_pct: { type: 'number', minimum: 0, maximum: 100 },
    condition_score: { type: 'integer', minimum: 1, maximum: 10 },
    verdict: { enum: AiCheckOutput.shape.verdict.options },
    defects: {
      type: 'array',
      maxItems: 12,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['code', 'label_cs', 'angle', 'severity'],
        properties: {
          code: { enum: AiDefectCode.options },
          label_cs: { type: 'string', maxLength: 80 },
          angle: ANGLE,
          severity: { enum: AiDefectSeverity.options },
        },
      },
    },
    angle_checks: {
      type: 'array',
      minItems: 6,
      maxItems: 6,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['angle', 'status', 'note_cs'],
        properties: {
          angle: ANGLE,
          status: { enum: ['ok', 'warn', 'unusable'] },
          note_cs: { type: 'string', maxLength: 120 },
        },
      },
    },
    label_sku_read: { type: ['string', 'null'], maxLength: 30 },
    summary_cs: { type: 'string', maxLength: 300 },
  },
} as const;

/** Postgres refuses NUL and lone surrogates in jsonb; a model cut off mid-character can produce both. */
function storable(value: unknown): unknown {
  if (typeof value === 'string') return value.replaceAll('\0', '').toWellFormed();
  if (Array.isArray(value)) return value.map(storable);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, storable(item)]));
  }
  return value;
}

/** Where and what kind of error, never the offending value. */
function describeIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map(({ path, code }) => `${path.map(String).join('.') || 'root'}: ${code}`)
    .join('; ');
}

export type ParsedAnswer = { ok: true; output: AiCheckOutput } | { ok: false; problem: string };

/** The model's answer, an object with `guided_json` and text without it, checked against the contract. */
export function parseAnswer(answer: unknown): ParsedAnswer {
  let value = answer;
  if (typeof answer === 'string') {
    try {
      value = JSON.parse(answer);
    } catch {
      return { ok: false, problem: 'not JSON' };
    }
  }
  const parsed = AiCheckOutput.safeParse(storable(value));
  return parsed.success
    ? { ok: true, output: parsed.data }
    : { ok: false, problem: describeIssues(parsed.error) };
}
