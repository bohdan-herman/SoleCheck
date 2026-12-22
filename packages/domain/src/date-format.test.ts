import { describe, expect, it } from 'vitest';
import { formatDay } from './date-format.ts';

describe('formatDay', () => {
  it('leaves out the current year', () => {
    const now = new Date(2026, 11, 22);
    expect(formatDay(new Date(2026, 2, 12), now)).toBe('12. 3.');
    expect(formatDay(new Date(2025, 11, 31), now)).toBe('31. 12. 2025');
  });
});
