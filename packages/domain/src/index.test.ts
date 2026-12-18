import { describe, expect, it } from 'vitest';
import { DOMAIN_PACKAGE } from './index.ts';

describe('@solecheck/domain', () => {
  it('is importable from the unit test runner', () => {
    expect(DOMAIN_PACKAGE).toBe('@solecheck/domain');
  });
});
