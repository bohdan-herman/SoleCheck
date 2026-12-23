-- =============================================================================
-- Migration 0012 (M5.3) — one order may have several pairs of its seller (D2-4),
-- so several listings may be sold in the same order. The unique index of 0001
-- allowed only one. That a pair is sold once does not depend on it: a listing
-- has a single `sold_order_id`, set only on the way active → sold (0002).
-- =============================================================================

drop index public.listings_sold_order_id_key;
create index listings_sold_order_id_idx on public.listings (sold_order_id);
