import { describe, expect, it } from 'vitest';
import { AiCheckOutput } from './ai.ts';
import scoutSixPhotos from './fixtures/ai/l4scout-six-photos.json' with { type: 'json' };
import scoutNoSchema from './fixtures/ai/l4scout-no-schema.json' with { type: 'json' };
import mistralCollage from './fixtures/ai/mistral-collage.json' with { type: 'json' };
import mistralSixPhotos from './fixtures/ai/mistral-six-photos.json' with { type: 'json' };

// Fixtures are real Workers AI answers recorded in spike S2 (docs/spikes/m0.md) for
// synthetic drawings of a sneaker, so their values say nothing about recognition quality.
describe('AiCheckOutput against recorded Workers AI answers', () => {
  it.each([
    ['llama-4-scout, 6 photos, guided_json', scoutSixPhotos],
    ['mistral-small-3.1, 6 photos, guided_json', mistralSixPhotos],
    ['mistral-small-3.1, 3x2 collage, guided_json', mistralCollage],
  ])('parses %s', (_name, answer) => {
    const parsed = AiCheckOutput.parse(answer);
    expect(parsed.angle_checks.map((check) => check.angle)).toEqual([
      'side',
      'toe',
      'heel',
      'sole',
      'label',
      'box',
    ]);
  });

  it('keeps an empty label_sku_read as an empty string (the SKU rule treats it as unread)', () => {
    expect(AiCheckOutput.parse(mistralSixPhotos).label_sku_read).toBe('');
  });

  it('rejects an answer generated without the schema (the model invents its own keys)', () => {
    expect(AiCheckOutput.safeParse(scoutNoSchema).success).toBe(false);
  });
});

describe('AiCheckOutput limits', () => {
  const valid = AiCheckOutput.parse(scoutSixPhotos);

  it('rejects out-of-range numbers and unknown fields', () => {
    expect(AiCheckOutput.safeParse({ ...valid, authenticity_pct: 100.5 }).success).toBe(false);
    expect(AiCheckOutput.safeParse({ ...valid, condition_score: 7.5 }).success).toBe(false);
    expect(AiCheckOutput.safeParse({ ...valid, confidence: 0.9 }).success).toBe(false);
  });

  it('requires exactly six angle checks', () => {
    expect(AiCheckOutput.safeParse({ ...valid, angle_checks: valid.angle_checks.slice(0, 5) }).success).toBe(
      false,
    );
  });

  it('rejects texts over the UI limits', () => {
    expect(AiCheckOutput.safeParse({ ...valid, summary_cs: 'x'.repeat(301) }).success).toBe(false);
    expect(AiCheckOutput.safeParse({ ...valid, label_sku_read: 'x'.repeat(31) }).success).toBe(false);
  });

  it('accepts null when the label is unreadable', () => {
    expect(AiCheckOutput.parse({ ...valid, label_sku_read: null }).label_sku_read).toBeNull();
  });
});
