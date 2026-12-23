-- =============================================================================
-- Migration 0006 (M3.7) — how many listings of a seller were ever rejected
-- (architecture.md § 9.5, `sellerStats` of the admin review).
--
-- The decisions in the append-only audit log are what counts: a rejected
-- listing may be deleted together with its checks, the entry stays.
--
-- `data->>'sellerId'` is not the key on purpose: `->>` is not LEAKPROOF, so
-- under RLS it can never be an index condition for solecheck_app. The
-- predicate can still be proven, and it leaves only the rejections to read.
-- =============================================================================

create index audit_log_ai_rejections_idx on public.audit_log (created_at)
  where action = 'ai_check.review' and data->>'decision' = 'reject';

-- The policies of 0002 are the second line and wider than the API: there, a
-- rejected or withdrawn listing is edited only after `reopen` has made it a
-- draft (architecture.md § 5.4, § 5.5).
comment on policy listings_update on public.listings is
  'Any own listing. The API narrows it: all fields in a draft, price and description while active; rejected and withdrawn only after reopen.';
comment on policy listing_photos_write on public.listing_photos is
  'Own listing outside a check and off sale. The API narrows it to a draft; rejected and withdrawn only after reopen.';
