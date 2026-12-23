import type { Badges } from '@solecheck/contracts';
import { countCs } from '@solecheck/domain';
import {
  CirclePlusIcon,
  MessageCircleIcon,
  SearchIcon,
  ShoppingBagIcon,
  UserRoundIcon,
  type LucideIcon,
} from '../ui/icons';

/** The five tabs of D2-12 in order; there is no «Domů» tab (design.md § 3.2). */
export const TABS = [
  { name: 'index', label: 'Katalog', icon: SearchIcon },
  { name: 'sell', label: 'Prodat', icon: CirclePlusIcon },
  { name: 'messages', label: 'Zprávy', icon: MessageCircleIcon },
  { name: 'cart', label: 'Košík', icon: ShoppingBagIcon },
  { name: 'account', label: 'Účet', icon: UserRoundIcon },
] as const satisfies readonly { name: string; label: string; icon: LucideIcon }[];

export type TabName = (typeof TABS)[number]['name'];

/** A tab's badge: a number (9+ caps the text) or a dot without a number (Účet). */
export type TabBadge = { kind: 'count'; count: number } | { kind: 'dot' } | null;

/** Inputs of the badges (design.md § 3.2): `GET /me/badges` and the local cart (M5.1). */
export type BadgeSources = {
  pendingAiChecks: number;
  unreadConversations: number;
  cartItems: number;
  salesToShip: number;
  /** Sum of `adminQueues` for admins, 0 otherwise. */
  adminQueueTotal: number;
};

export const NO_BADGES: BadgeSources = {
  pendingAiChecks: 0,
  unreadConversations: 0,
  cartItems: 0,
  salesToShip: 0,
  adminQueueTotal: 0,
};

/** What the server counts; a guest, or nobody yet, has nothing. */
export function badgeSources(badges: Badges | undefined): BadgeSources {
  if (!badges) return NO_BADGES;
  const { pendingAiChecks, unreadConversations, salesToShip, adminQueues } = badges;
  // `products` is the size of the catalogue: nothing there waits for anybody.
  const { aiReviews = 0, reports = 0, payouts = 0, ledgerMismatches = 0 } = adminQueues ?? {};
  const adminQueueTotal = aiReviews + reports + payouts + ledgerMismatches;
  return { ...NO_BADGES, pendingAiChecks, unreadConversations, salesToShip, adminQueueTotal };
}

function count(n: number): TabBadge {
  return n > 0 ? { kind: 'count', count: n } : null;
}

export function tabBadge(tab: TabName, sources: BadgeSources): TabBadge {
  switch (tab) {
    case 'index':
      return null;
    case 'sell':
      return count(sources.pendingAiChecks);
    case 'messages':
      return count(sources.unreadConversations);
    case 'cart':
      return count(sources.cartItems);
    case 'account':
      return sources.salesToShip > 0 || sources.adminQueueTotal > 0 ? { kind: 'dot' } : null;
  }
}

export function badgeText(badge: TabBadge): string | null {
  if (badge?.kind !== 'count') return null;
  return badge.count > 9 ? '9+' : String(badge.count);
}

/** The tab's screen-reader label, e.g. «Zprávy, 3 nepřečtené» (design.md § 8.12). */
export function tabAccessibilityLabel(label: string, tab: TabName, badge: TabBadge): string {
  if (badge === null) return label;
  if (badge.kind === 'dot') return `${label}, vyžaduje pozornost`;
  switch (tab) {
    case 'messages':
      return `${label}, ${countCs(badge.count, 'unread')}`;
    case 'cart':
      return `${label}, ${countCs(badge.count, 'pair')}`;
    case 'sell':
      return `${label}, probíhající kontroly: ${badge.count}`;
    default:
      return `${label}, ${badge.count}`;
  }
}
