import { describe, expect, it } from 'vitest';
import { formatSize, spokenSize } from './size-format.ts';

describe('sizes in text (design.md § 9, § 11.1)', () => {
  it('uses a decimal comma', () => {
    expect(formatSize('EU', 42.5)).toBe('EU 42,5');
    expect(formatSize('US', 9)).toBe('US 9');
  });

  it('reads halves as words', () => {
    expect(spokenSize('EU', 42.5)).toBe('EU 42 a půl');
    expect(spokenSize('EU', 43)).toBe('EU 43');
  });
});
