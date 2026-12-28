-- =============================================================================
-- Migration 0020 (M8.2) — what the matrix of foreign rows has found
-- (architecture.md § 10.4).
-- =============================================================================

-- 1. ---------------------------------------------------------------------------
-- The tables of Better Auth and the events of Stripe had no RLS (0002): sessions
-- are looked up before a user is known. They always are as the system, though,
-- so the same second line holds here: a query on behalf of a user sees no
-- session, no password hash and no code, not even their own.

alter table public.auth_sessions enable row level security;
alter table public.auth_sessions force row level security;
alter table public.auth_accounts enable row level security;
alter table public.auth_accounts force row level security;
alter table public.auth_verifications enable row level security;
alter table public.auth_verifications force row level security;
alter table public.stripe_events enable row level security;
alter table public.stripe_events force row level security;

create policy auth_sessions_system on public.auth_sessions for all
  using (app.is_system()) with check (app.is_system());
create policy auth_accounts_system on public.auth_accounts for all
  using (app.is_system()) with check (app.is_system());
create policy auth_verifications_system on public.auth_verifications for all
  using (app.is_system()) with check (app.is_system());
create policy stripe_events_system on public.stripe_events for all
  using (app.is_system()) with check (app.is_system());

-- 2. ---------------------------------------------------------------------------
-- The policy `conversations_update` lets either of the two people change the
-- whole row: also put a stranger in the place of the other one, who would then
-- read their messages, or mark messages as read for the other one.

create or replace function app.conversations_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.id, new.listing_id, new.buyer_id, new.seller_id, new.created_at)
     is distinct from (old.id, old.listing_id, old.buyer_id, old.seller_id, old.created_at) then
    raise exception 'who a conversation is between, and about what, does not change' using errcode = 'P0001';
  end if;
  if app.is_system() then
    return new;
  end if;
  if (new.buyer_last_read_at is distinct from old.buyer_last_read_at
      and old.buyer_id is distinct from app.current_user_id())
     or (new.seller_last_read_at is distinct from old.seller_last_read_at
         and old.seller_id is distinct from app.current_user_id()) then
    raise exception 'people mark messages as read only for themselves' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger conversations_guard before update on public.conversations
  for each row execute function app.conversations_guard();
