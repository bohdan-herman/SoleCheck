import { describe, expect, it } from '@jest/globals';
import { badgeText, NO_BADGES, TABS, tabAccessibilityLabel, tabBadge } from './tabs';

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

  it('announces the badge to screen readers', () => {
    expect(tabAccessibilityLabel('Zprávy', 'messages', { kind: 'count', count: 3 })).toBe(
      'Zprávy, 3 nepřečtené',
    );
    expect(tabAccessibilityLabel('Katalog', 'index', null)).toBe('Katalog');
  });
});
