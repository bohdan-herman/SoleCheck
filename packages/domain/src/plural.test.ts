import { describe, expect, it } from 'vitest';
import { countCs } from './plural.ts';

describe('Czech plurals (design.md § 11.1)', () => {
  it.each([
    [0, '0 párů'],
    [1, '1 pár'],
    [2, '2 páry'],
    [4, '4 páry'],
    [5, '5 párů'],
    [22, '22 párů'],
    [101, '101 párů'],
    [1_280, '1\u00a0280 párů'],
  ])('%d → %s', (count, text) => {
    expect(countCs(count, 'pair')).toBe(text);
  });

  it('knows the other counted words', () => {
    expect([1, 3, 5].map((n) => countCs(n, 'unread'))).toEqual([
      '1 nepřečtená',
      '3 nepřečtené',
      '5 nepřečtených',
    ]);
    expect([1, 3, 6].map((n) => countCs(n, 'active'))).toEqual(['1 aktivní', '3 aktivní', '6 aktivních']);
  });
});
