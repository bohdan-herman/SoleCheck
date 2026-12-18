import { describe, expect, it } from 'vitest';
import * as domain from './index.ts';

describe('@solecheck/domain', () => {
  it('exports the money helpers from its entry point', () => {
    expect(typeof domain.formatCzk).toBe('function');
    expect(typeof domain.czkToStripeAmount).toBe('function');
  });
});
