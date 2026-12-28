import { describe, expect, it } from 'vitest';
import { networkOf } from './client-ip.ts';

/** plan.md M8.3, SEC-001 in review-m8.md; the addresses are of the documentation ranges. */
describe('networkOf', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:0DB8:0001:0002::1', '2001:db8:1:2::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['2001:db8:0:0:9::', '2001:db8:0:0::/64'],
    ['2001:db8:1:3::1', '2001:db8:1:3::/64'],
    ['::1', '0:0:0:0::/64'],
    // The same IPv4 address in both notations, never a network that all of them share.
    ['::ffff:203.0.113.7', '203.0.113.7'],
    ['::FFFF:cb00:7107', '203.0.113.7'],
    ['::ffff:0.0.0.1', '0.0.0.1'],
    ['unknown', 'unknown'],
    ['not:an:address', 'not:an:address'],
  ])('%s → %s', (ip, network) => {
    expect(networkOf(ip)).toBe(network);
  });
});
