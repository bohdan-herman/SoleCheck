import { z } from 'zod';

/**
 * The JSON a vision model returns for one AI check (architecture.md § 9.3). The same
 * shape goes to Workers AI as `guided_json`; the answer is still parsed here, because
 * constrained decoding is a model-side promise, not a guarantee (spike S2,
 * docs/spikes/m0.md).
 */
export const AiAngle = z.enum(['side', 'toe', 'heel', 'sole', 'label', 'box']);
export type AiAngle = z.infer<typeof AiAngle>;

export const AiDefectCode = z.enum([
  'sole_separation',
  'midsole_dirt',
  'toe_crease',
  'heel_wear',
  'outsole_wear',
  'upper_stain',
  'upper_tear',
  'yellowing',
  'missing_laces',
  'box_damage',
  'other',
]);
export type AiDefectCode = z.infer<typeof AiDefectCode>;

export const AiDefectSeverity = z.enum(['minor', 'moderate', 'major']);
export type AiDefectSeverity = z.infer<typeof AiDefectSeverity>;

export const AiDefect = z.strictObject({
  code: AiDefectCode,
  label_cs: z.string().max(80),
  angle: AiAngle,
  severity: AiDefectSeverity,
});
export type AiDefect = z.infer<typeof AiDefect>;

export const AiAngleCheck = z.strictObject({
  angle: AiAngle,
  status: z.enum(['ok', 'warn', 'unusable']),
  note_cs: z.string().max(120),
});
export type AiAngleCheck = z.infer<typeof AiAngleCheck>;

export const AiCheckOutput = z.strictObject({
  authenticity_pct: z.number().min(0).max(100),
  condition_score: z.number().int().min(1).max(10),
  verdict: z.enum(['ok', 'suspicious', 'fake']),
  defects: z.array(AiDefect).max(12),
  angle_checks: z.array(AiAngleCheck).length(6),
  // Models also answer "" for an unreadable label (spike S2): the § 9.4 SKU rule must
  // treat an empty string like null.
  label_sku_read: z.string().max(30).nullable(),
  summary_cs: z.string().max(300),
});
export type AiCheckOutput = z.infer<typeof AiCheckOutput>;
