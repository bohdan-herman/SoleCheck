import { describe, expect, it } from '@jest/globals';
import { badgeSources, badgeText, NO_BADGES, TABS, tabAccessibilityLabel, tabBadge } from './tabs';

describe('tabs (D2-12, design.md § 3.2)', () => {
  it('are Katalog · Prodat · Zprávy · Košík · Účet, without Domů', () => {
    expect(TABS.map((t) => t.label)).toEqual(['Katalog', 'Prodat', 'Zprávy', 'Košík', 'Účet']);
  });

  it('show no badges without data', () => {
    for (const tab of TABS) expect(tabBadge(tab.name, NO_BADGES)).toBeNull();
  });

  it('count AI checks, unread conversations and cart items; Katalog never has a badge', () => {
    const sources = { ...NO_BADGES, pendingAiChecks: 2, unreadConversations: 12, cartItems: 3 };
    expect(tabBadge('index', sources)).toBeNull();
    expect(badgeText(tabBadge('sell', sources))).toBe('2');
    expect(badgeText(tabBadge('messages', sources))).toBe('9+');
    expect(badgeText(tabBadge('cart', sources))).toBe('3');
  });

  it('marks Účet with a dot for sales to ship or admin queues', () => {
    expect(tabBadge('account', { ...NO_BADGES, salesToShip: 1 })).toEqual({ kind: 'dot' });
    expect(tabBadge('account', { ...NO_BADGES, adminQueueTotal: 4 })).toEqual({ kind: 'dot' });
    expect(badgeText({ kind: 'dot' })).toBeNull();
  });

  it('take their numbers from the server; admin queues count together, the catalogue does not', () => {
    const badges = {
      unreadConversations: 3,
      salesToShip: 0,
      ordersInTransit: 5,
      activeListings: 6,
      pendingAiChecks: 1,
    };
    expect(badgeSources(undefined)).toBe(NO_BADGES);
    expect(badgeSources({ ...badges, adminQueues: null })).toEqual({
      ...NO_BADGES,
      unreadConversations: 3,
      pendingAiChecks: 1,
    });
    const adminQueues = { aiReviews: 1, reports: 2, payouts: 0, products: 60 };
    expect(badgeSources({ ...badges, adminQueues }).adminQueueTotal).toBe(3);
  });

  it('announces the badge to screen readers', () => {
    const count = (n: number) => ({ kind: 'count', count: n }) as const;
    expect(tabAccessibilityLabel('Zprávy', 'messages', count(1))).toBe('Zprávy, 1 nepřečtená');
    expect(tabAccessibilityLabel('Zprávy', 'messages', count(3))).toBe('Zprávy, 3 nepřečtené');
    expect(tabAccessibilityLabel('Zprávy', 'messages', count(12))).toBe('Zprávy, 12 nepřečtených');
    expect(tabAccessibilityLabel('Košík', 'cart', count(2))).toBe('Košík, 2 páry');
    expect(tabAccessibilityLabel('Prodat', 'sell', count(2))).toBe('Prodat, probíhající kontroly: 2');
    expect(tabAccessibilityLabel('Účet', 'account', { kind: 'dot' })).toBe('Účet, vyžaduje pozornost');
    expect(tabAccessibilityLabel('Katalog', 'index', null)).toBe('Katalog');
  });
});
