import { describe, expect, it } from '@jest/globals';
import { clampOffset, offsetForTap } from './zoom';

describe('zoom (design.md C6)', () => {
  it('keeps the photo over the screen', () => {
    expect(clampOffset(50, 400, 1)).toBe(0);
    expect(clampOffset(500, 400, 2)).toBe(200);
    expect(clampOffset(-500, 400, 2)).toBe(-200);
    expect(clampOffset(-30, 400, 2)).toBe(-30);
  });

  it('zooms towards the tapped point', () => {
    expect(offsetForTap(200, 400, 2.5)).toBe(0);
    expect(offsetForTap(100, 400, 2.5)).toBe(150);
    expect(offsetForTap(0, 400, 2.5)).toBe(300);
  });
});
