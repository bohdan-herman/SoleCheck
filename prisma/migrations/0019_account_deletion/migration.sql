-- =============================================================================
-- Migration 0019 (M7.3) — a deleted account stays deleted (architecture.md § 10.5).
--
-- The row of a deleted user stays, because orders, ledger entries and messages
-- point to it. So a foreign key does not stop a request that was let in just
-- before the deletion from writing something new for that person afterwards:
-- a session, a listing, a payout. This guard does.
--
-- It takes the same lock on the user as the foreign key does a moment later
-- (FOR KEY SHARE), and the deletion locks the user FOR UPDATE. Whoever comes
-- first is seen by the other: either the deletion finds the new row, or the
-- new row finds the account deleted and is refused with SC401.
-- =============================================================================

-- Reads `users` as the system for one query, as app.public_profile (0004) does.
create or replace function app.live_user_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  owner_id uuid := (to_jsonb(new) ->> tg_argv[0])::uuid;
  caller text := coalesce(current_setting('app.actor', true), '');
  is_live boolean;
begin
  perform set_config('app.actor', 'system', true);
  select true into is_live
  from public.users u where u.id = owner_id and u.deleted_at is null
  for key share;
  perform set_config('app.actor', caller, true);
  if is_live is null then
    raise exception 'the account does not exist any more' using errcode = 'SC401';
  end if;
  return new;
end $$;

create trigger auth_sessions_live_user before insert on public.auth_sessions
  for each row execute function app.live_user_guard('user_id');
create trigger auth_accounts_live_user before insert on public.auth_accounts
  for each row execute function app.live_user_guard('user_id');
-- A token moves to whoever is signed in on the device now.
create trigger push_tokens_live_user before insert or update of user_id on public.push_tokens
  for each row execute function app.live_user_guard('user_id');
create trigger payout_details_live_user before insert on public.payout_details
  for each row execute function app.live_user_guard('user_id');
-- Checkout, payouts and every step of an order begin with a key.
create trigger idempotency_keys_live_user before insert on public.idempotency_keys
  for each row execute function app.live_user_guard('user_id');
create trigger payments_live_user before insert on public.payments
  for each row execute function app.live_user_guard('buyer_id');
create trigger conversations_live_user before insert on public.conversations
  for each row execute function app.live_user_guard('buyer_id');
create trigger messages_live_user before insert on public.messages
  for each row execute function app.live_user_guard('sender_id');
create trigger message_reports_live_user before insert on public.message_reports
  for each row execute function app.live_user_guard('reporter_id');
create trigger listings_live_seller_insert before insert on public.listings
  for each row execute function app.live_user_guard('seller_id');
create trigger listings_live_seller_status before update of status on public.listings
  for each row when (new.status in ('draft', 'checking', 'active') and new.status is distinct from old.status)
  execute function app.live_user_guard('seller_id');

-- listings_status_guard as in 0002, and two transitions more: when an account
-- is deleted, the system withdraws also what is being checked, and a draft
-- that has to stay because of messages or an old order.
create or replace function app.listings_status_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  privileged boolean := app.is_system() or app.is_admin();
  photo_angles integer;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'a listing starts as draft, not %', new.status using errcode = 'P0001';
    end if;
    return new;
  end if;

  if new.status = old.status then
    return new;
  end if;

  if not (
       (old.status = 'draft'     and new.status in ('checking', 'withdrawn'))
    or (old.status = 'checking'  and new.status in ('active', 'rejected', 'draft', 'withdrawn'))
    or (old.status = 'rejected'  and new.status = 'draft')
    or (old.status = 'active'    and new.status in ('sold', 'withdrawn', 'draft'))
    or (old.status = 'withdrawn' and new.status = 'draft')
    or (old.status = 'sold'      and new.status = 'active')
  ) then
    raise exception 'listing status transition % -> % is not allowed', old.status, new.status
      using errcode = 'P0001';
  end if;

  if new.status in ('active', 'rejected', 'sold') and not privileged then
    raise exception 'listing status % is set by the system or an admin only', new.status
      using errcode = 'P0001';
  end if;

  if new.status = 'withdrawn' and old.status <> 'active' and not app.is_system() then
    raise exception 'a listing in % is withdrawn by the system only', old.status using errcode = 'P0001';
  end if;

  -- Submitting needs all six angles, including the box (D2-10, § 5.5).
  if new.status = 'checking' then
    select count(distinct p.angle) into photo_angles
    from public.listing_photos p where p.listing_id = new.id;
    if photo_angles <> 6 then
      raise exception 'a listing needs 6 photos before the check, has %', photo_angles
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
