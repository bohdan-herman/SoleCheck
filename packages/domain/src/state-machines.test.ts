import { describe, expect, it } from 'vitest';
import {
  AI_CHECK_STATUSES,
  canTransitionAiCheck,
  canTransitionPayout,
  isOpenPayout,
  PAYOUT_STATUSES,
  canTransitionListing,
  canTransitionOrder,
  isDecidedAiCheck,
  isDeletableListing,
  isPublicListing,
  LISTING_ACTORS,
  LISTING_STATUSES,
  listingStatusForBuyer,
  ORDER_ACTORS,
  ORDER_STATUSES,
} from './state-machines.ts';

/** The table of architecture.md § 6.1, written out by hand; every other combination is refused. */
const ALLOWED = new Set([
  'draft → checking (seller)',
  'checking → active (system)',
  'checking → active (admin)',
  'checking → rejected (admin)',
  'checking → draft (seller)',
  'rejected → draft (seller)',
  'active → sold (system)',
  'active → withdrawn (seller)',
  // The account of the seller has been deleted (§ 10.5).
  'active → withdrawn (system)',
  'checking → withdrawn (system)',
  'draft → withdrawn (system)',
  'active → draft (seller)',
  'withdrawn → draft (seller)',
  'sold → active (system)',
]);

const EVERY_COMBINATION = LISTING_STATUSES.flatMap((from) =>
  LISTING_STATUSES.flatMap((to) => LISTING_ACTORS.map((actor) => ({ from, to, actor }))),
);

describe('listing state machine (architecture.md § 6.1)', () => {
  it('covers every pair of statuses for every actor', () => {
    expect(EVERY_COMBINATION).toHaveLength(6 * 6 * 3);
  });

  it.each(EVERY_COMBINATION)('$from → $to ($actor)', ({ from, to, actor }) => {
    expect(canTransitionListing(from, to, actor)).toBe(ALLOWED.has(`${from} → ${to} (${actor})`));
  });

  it('knows which statuses are public and which may be deleted', () => {
    expect(LISTING_STATUSES.filter(isPublicListing)).toEqual(['active', 'sold']);
    expect(LISTING_STATUSES.filter(isDeletableListing)).toEqual(['draft', 'rejected', 'withdrawn']);
  });

  it('tells a buyer only that a pair is off sale, never why (D2-10)', () => {
    expect(LISTING_STATUSES.map(listingStatusForBuyer)).toEqual([
      'withdrawn',
      'withdrawn',
      'active',
      'sold',
      'withdrawn',
      'withdrawn',
    ]);
  });
});

describe('state machine of a paid order (architecture.md § 6.2)', () => {
  const allowed = new Set([
    'new → shipped (seller)',
    'new → shipped (admin)',
    'new → cancelled (admin)',
    'shipped → delivered (buyer)',
    'shipped → delivered (system)',
    'shipped → delivered (admin)',
    'shipped → cancelled (admin)',
  ]);
  const combinations = ORDER_STATUSES.flatMap((from) =>
    ORDER_STATUSES.flatMap((to) => ORDER_ACTORS.map((actor) => ({ from, to, actor }))),
  );

  it.each(combinations)('$from → $to ($actor)', ({ from, to, actor }) => {
    expect(canTransitionOrder(from, to, actor)).toBe(allowed.has(`${from} → ${to} (${actor})`));
  });
});

describe('state machine of a payout (architecture.md § 6.3)', () => {
  const allowed = new Set([
    'requested → approved',
    'requested → paid',
    'requested → rejected',
    'approved → paid',
    'approved → rejected',
  ]);

  it.each(PAYOUT_STATUSES.flatMap((from) => PAYOUT_STATUSES.map((to) => ({ from, to }))))(
    '$from → $to',
    ({ from, to }) => {
      expect(canTransitionPayout(from, to)).toBe(allowed.has(`${from} → ${to}`));
    },
  );

  it('is open until the money has left or come back', () => {
    expect(PAYOUT_STATUSES.filter(isOpenPayout)).toEqual(['requested', 'approved']);
  });
});

describe('AI check state machine (architecture.md § 6.4)', () => {
  const allowed = new Set([
    'queued → running',
    'queued → failed',
    'queued → needs_review',
    'running → completed',
    'running → needs_review',
    'running → queued',
    'running → failed',
    'needs_review → reviewed',
    'needs_review → failed',
  ]);

  it.each(AI_CHECK_STATUSES.flatMap((from) => AI_CHECK_STATUSES.map((to) => ({ from, to }))))(
    '$from → $to',
    ({ from, to }) => {
      expect(canTransitionAiCheck(from, to)).toBe(allowed.has(`${from} → ${to}`));
    },
  );

  it('tells the seller nothing before the check is decided', () => {
    expect(AI_CHECK_STATUSES.filter(isDecidedAiCheck)).toEqual(['completed', 'reviewed']);
  });
});
