-- =============================================================================
-- Migration 0003 (M2.3) — partial indexes the public catalogue can really use.
--
-- Under Row Level Security a condition may enter an index scan only when its
-- operator is LEAKPROOF. Enum equality is not, so for solecheck_app
-- `status = 'active'` never starts the (status, …) indexes of 0001 and every
-- catalogue query read the whole table. A partial index needs no such
-- comparison: the planner only proves its predicate from the query.
-- =============================================================================

-- «Nejnovější» (the default order), and every filter that sorts by it.
create index listings_active_newest_idx on public.listings (published_at desc, id) where status = 'active';

-- «Nejlevnější» / «Nejdražší» (read backwards) and the price range.
create index listings_active_price_idx on public.listings (price_czk, id) where status = 'active';
