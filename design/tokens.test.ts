/**
 * Checks WCAG 2.2 contrast of every token pair in `contrastPairs`, for light
 * and dark themes. No dependencies:
 *
 *   node --test design/tokens.test.ts                # check
 *   node design/tokens.test.ts --table               # print the markdown table for docs/design.md
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { themes, contrastPairs, swatches, typography, spacing, layout, type ColorSchemeName } from './tokens.ts';

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`not an opaque #RRGGBB colour: ${hex}`);
  const n = parseInt(m[1]!, 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const schemes: ColorSchemeName[] = ['light', 'dark'];

for (const scheme of schemes) {
  test(`contrast: ${scheme}`, () => {
    const failures = contrastPairs(themes[scheme])
      .map(([fg, bg, min, use]) => ({ fg, bg, min, use, ratio: contrast(fg, bg) }))
      .filter((p) => p.ratio < p.min)
      .map((p) => `${p.use}: ${p.fg} on ${p.bg} = ${p.ratio.toFixed(2)} < ${p.min}`);
    assert.deepEqual(failures, []);
  });
}

test('light and dark define the same roles', () => {
  const keys = (o: object): string[] =>
    Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v).map((s) => `${k}.${s}`) : [k]));
  assert.deepEqual(keys(themes.light).sort(), keys(themes.dark).sort());
});

test('the tick on every colour swatch is at least 3:1', () => {
  for (const [name, { fill, check }] of Object.entries(swatches)) assert.ok(contrast(fill, check) >= 3, name);
});

test('type: body text >= 16, nothing below 11', () => {
  assert.ok(typography.body.fontSize >= 16);
  for (const [role, t] of Object.entries(typography)) assert.ok(t.fontSize >= 11, role);
  for (const [role, t] of Object.entries(typography)) assert.ok(t.lineHeight >= t.fontSize, role);
});

test('spacing on a 2/4-pt grid, targets >= platform minimum', () => {
  for (const v of Object.values(spacing)) assert.equal(v % 2, 0);
  assert.ok(layout.buttonHeight.md >= layout.minTarget.ios);
  assert.ok(layout.inputHeight >= layout.minTarget.android);
});

if (process.argv.includes('--table')) {
  const rows = contrastPairs(themes.light).map((p, i) => {
    const d = contrastPairs(themes.dark)[i]!;
    return `| ${p[3]} | \`${p[0]}\` / \`${p[1]}\` | ${contrast(p[0], p[1]).toFixed(2)} | \`${d[0]}\` / \`${d[1]}\` | ${contrast(d[0], d[1]).toFixed(2)} | ${p[2]} |`;
  });
  console.log('| Пара | Светлая | Контраст | Тёмная | Контраст | Мин. |\n|---|---|---:|---|---:|---:|\n' + rows.join('\n'));
}
