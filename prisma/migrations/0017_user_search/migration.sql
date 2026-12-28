-- =============================================================================
-- Migration 0017 (M7.1) — the users an administrator looks for
-- (architecture.md § 5.1, plan.md M7.1).
--
-- The search is for a part of an e-mail or a name. Under RLS a trigram index
-- cannot serve it: LIKE is not LEAKPROOF (0003), and unlike `products` a user
-- is not public. So the search walks this index from the newest account and
-- stops as soon as the page is full, instead of reading and sorting the table.
-- =============================================================================
create index users_newest_idx on public.users (created_at desc, id desc);

-- «Jen administrátoři»: a handful of rows, found without looking at the others.
create index users_admins_idx on public.users (created_at desc, id desc) where role = 'admin';
