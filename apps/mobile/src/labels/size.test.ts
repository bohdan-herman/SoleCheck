import { describe, expect, it } from '@jest/globals';
import { otherSizes } from './size';

const systems = (preferred: 'EU' | 'US' | 'UK') =>
  otherSizes({ brand: 'Nike', gender: 'men' }, 43, preferred).map(({ system }) => system);

describe('otherSizes', () => {
  it('puts the system of U10 first', () => {
    expect([systems('EU'), systems('US'), systems('UK')]).toEqual([
      ['US', 'UK'],
      ['US', 'UK'],
      ['UK', 'US'],
    ]);
  });

  it('leaves out what the chart does not reach', () => {
    expect(otherSizes({ brand: 'Nike', gender: 'men' }, 16, 'US')).toEqual([]);
  });
});
