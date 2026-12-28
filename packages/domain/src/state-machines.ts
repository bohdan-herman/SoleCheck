/**
 * State machines of architecture.md § 6. The services ask here before every
 * change of status and then make a conditional UPDATE; database triggers
 * (migration 0002) refuse the same transitions as a second line.
 */

export const LISTING_STATUSES = ['draft', 'checking', 'active', 'sold', 'rejected', 'withdrawn'] as const;
export type ListingState = (typeof LISTING_STATUSES)[number];

/** `system` is the Worker without a user: the AI consumer, the Stripe webhook, Cron. */
export const LISTING_ACTORS = ['seller', 'admin', 'system'] as const;
export type ListingActor = (typeof LISTING_ACTORS)[number];

type Transitions<State extends string, Actor extends string> = Readonly<
  Record<State, Partial<Record<State, readonly Actor[]>>>
>;

const LISTING_TRANSITIONS: Transitions<ListingState, ListingActor> = {
  // `withdrawn` by the system: the account of the seller has been deleted (§ 10.5).
  draft: { checking: ['seller'], withdrawn: ['system'] },
  // The AI itself never rejects: only a person does (§ 6.1).
  checking: { active: ['system', 'admin'], rejected: ['admin'], draft: ['seller'], withdrawn: ['system'] },
  active: { sold: ['system'], withdrawn: ['seller', 'system'], draft: ['seller'] },
  sold: { active: ['system'] },
  rejected: { draft: ['seller'] },
  withdrawn: { draft: ['seller'] },
};

export function canTransitionListing(from: ListingState, to: ListingState, actor: ListingActor): boolean {
  return LISTING_TRANSITIONS[from][to]?.includes(actor) ?? false;
}

/** Statuses everyone sees, photos included; leaving them must also clear the photo visibility cache. */
export function isPublicListing(status: ListingState): boolean {
  return status === 'active' || status === 'sold';
}

/**
 * What the other side of a chat is told about a listing. That it is off sale,
 * but not whether it is being checked again or was rejected (D2-10); the same
 * rule as in `app.conversation_listing` (migration 0007).
 */
export function listingStatusForBuyer(status: ListingState): ListingState {
  return isPublicListing(status) ? status : 'withdrawn';
}

/** A listing without orders may be deleted by its seller in these statuses (§ 6.1). */
export function isDeletableListing(status: ListingState): boolean {
  return status === 'draft' || status === 'rejected' || status === 'withdrawn';
}

export const ORDER_STATUSES = ['new', 'shipped', 'delivered', 'cancelled'] as const;
export type OrderState = (typeof ORDER_STATUSES)[number];

/** Not at their end yet, paid for or not. */
export const OPEN_ORDER_STATUSES = ['new', 'shipped'] as const satisfies readonly OrderState[];

/** `system` is Cron, which confirms a delivery nobody has confirmed. */
export const ORDER_ACTORS = ['buyer', 'seller', 'admin', 'system'] as const;
export type OrderActor = (typeof ORDER_ACTORS)[number];

/**
 * § 6.2, for orders that are paid: until then only the payment decides about
 * an order. `delivered` is the end for everybody, because the money goes to
 * the seller with it (D2-8).
 */
const ORDER_TRANSITIONS: Transitions<OrderState, OrderActor> = {
  new: { shipped: ['seller', 'admin'], cancelled: ['admin'] },
  shipped: { delivered: ['buyer', 'system', 'admin'], cancelled: ['admin'] },
  delivered: {},
  cancelled: {},
};

export function canTransitionOrder(from: OrderState, to: OrderState, actor: OrderActor): boolean {
  return ORDER_TRANSITIONS[from][to]?.includes(actor) ?? false;
}

export const PAYOUT_STATUSES = ['requested', 'approved', 'paid', 'rejected'] as const;
export type PayoutState = (typeof PAYOUT_STATUSES)[number];

/** § 6.3; every step is a decision of an admin. `approved` may be left out. */
const PAYOUT_TRANSITIONS: Readonly<Record<PayoutState, readonly PayoutState[]>> = {
  requested: ['approved', 'paid', 'rejected'],
  approved: ['paid', 'rejected'],
  paid: [],
  rejected: [],
};

export function canTransitionPayout(from: PayoutState, to: PayoutState): boolean {
  return PAYOUT_TRANSITIONS[from].includes(to);
}

/** Its money is set aside and waits for a decision; a person has at most one such request. */
export function isOpenPayout(status: PayoutState): boolean {
  return PAYOUT_TRANSITIONS[status].length > 0;
}

export const OPEN_PAYOUT_STATUSES = PAYOUT_STATUSES.filter(isOpenPayout);

/** Every listing is checked with one photo of each, in this order (`position` 0–5). */
export const PHOTO_ANGLES = ['side', 'toe', 'heel', 'sole', 'label', 'box'] as const;
export type PhotoAngleName = (typeof PHOTO_ANGLES)[number];

export const AI_CHECK_STATUSES = [
  'queued',
  'running',
  'completed',
  'needs_review',
  'reviewed',
  'failed',
] as const;
export type AiCheckState = (typeof AI_CHECK_STATUSES)[number];

/** § 6.4; `queued → needs_review` is the dead-letter queue giving up on a check. */
const AI_CHECK_TRANSITIONS: Readonly<Record<AiCheckState, readonly AiCheckState[]>> = {
  queued: ['running', 'failed', 'needs_review'],
  running: ['completed', 'needs_review', 'queued', 'failed'],
  completed: [],
  // Its listing has gone with the account of the seller (§ 10.5): there is nothing left to decide.
  needs_review: ['reviewed', 'failed'],
  reviewed: [],
  failed: [],
};

export function canTransitionAiCheck(from: AiCheckState, to: AiCheckState): boolean {
  return AI_CHECK_TRANSITIONS[from].includes(to);
}

/** The seller may learn the outcome only now; before it, not even that the check is doubtful (D2-10). */
export function isDecidedAiCheck(status: AiCheckState): boolean {
  return status === 'completed' || status === 'reviewed';
}
