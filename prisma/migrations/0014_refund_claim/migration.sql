-- =============================================================================
-- Migration 0014 (M5.8) — one request at a time carries out a refund
-- (architecture.md § 7.2).
--
-- The mark of 0013 says that the money of an order is on its way back, not who
-- is asking Stripe for it. `refund_claim` is a random token of whoever is, and
-- `refund_claimed_at` the time from which their claim runs out. It is not
-- `updated_at`, which every write of the order moves.
-- =============================================================================
alter table public.orders
  add column refund_claim      uuid,
  add column refund_claimed_at timestamptz(6),
  add constraint orders_refund_claim_ck check (
    (refund_claim is null and refund_claimed_at is null)
    or (refund_started_at is not null and refund_claimed_at is not null));

-- Cron: unfinished refunds, the one nobody has looked at for the longest time first.
drop index public.orders_refund_unfinished_idx;
create index orders_refund_unfinished_idx on public.orders (refund_claimed_at)
  where refund_started_at is not null;
