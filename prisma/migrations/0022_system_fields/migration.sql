-- =============================================================================
-- Migration 0022 (M8.3, SEC-005) — what belongs to the system is written by the
-- system alone (architecture.md §§ 5.1, 5.2, 5.4, 5.17).
--
-- The policies of 0002 say whose row it is, not which of its columns. The API
-- never lets a user near the ones below; now a mistake in it would not either.
-- Both guards name what a user may change, so a new column is the system's until
-- somebody decides otherwise.
-- =============================================================================

-- 1. ---------------------------------------------------------------------------
-- One's own name and phone; roles have a guard of their own (0002).
create or replace function app.users_system_fields_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  open_fields constant text[] := '{name,phone,role,updated_at}';
begin
  if not app.is_system() and to_jsonb(new) - open_fields is distinct from to_jsonb(old) - open_fields then
    raise exception 'only the system changes this field of a user' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger users_system_fields_guard before update on public.users
  for each row execute function app.users_system_fields_guard();

-- 2. ---------------------------------------------------------------------------
create or replace function app.listings_system_fields_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  open_fields text[] := '{status,price_czk,description,version,updated_at,reserved_payment_id,reserved_until}';
  -- What the check was about; it changes only before the next one.
  checked_fields constant text[] := '{product_id,size_eu,condition}';
  -- What the check has brought.
  result_fields constant text[] := '{current_ai_check_id,ai_condition_score,ai_authenticity_pct,published_at}';
  has_result boolean :=
    num_nonnulls(new.current_ai_check_id, new.ai_condition_score, new.ai_authenticity_pct, new.published_at) > 0;
begin
  if app.is_system() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if has_result or num_nonnulls(new.reserved_payment_id, new.sold_order_id) > 0 then
      raise exception 'a new listing has not been checked, reserved or sold' using errcode = 'P0001';
    end if;
    return new;
  end if;

  -- A reservation that is over may be cleared, never made.
  if new.reserved_payment_id is not null
     and (new.reserved_payment_id, new.reserved_until)
         is distinct from (old.reserved_payment_id, old.reserved_until) then
    raise exception 'only the system reserves a pair' using errcode = 'P0001';
  end if;

  if old.status = 'draft' then
    open_fields := open_fields || checked_fields;
  end if;
  -- Reopened: the old result does not describe the listing any more.
  if new.status = 'draft' and not has_result then
    open_fields := open_fields || result_fields;
  end if;
  -- Approved: with the numbers of the check this very administrator has just decided, and no others.
  if old.status = 'checking' and new.status = 'active' and app.is_admin() and exists (
    select 1 from public.ai_checks c
    where c.id = new.current_ai_check_id and c.listing_id = new.id
      and c.status = 'reviewed' and c.verdict = 'ok' and c.reviewed_by = app.current_user_id()
      and case
        when c.condition_score is null or c.authenticity_pct is null
          then num_nonnulls(new.ai_condition_score, new.ai_authenticity_pct) = 0
        else new.ai_condition_score = c.condition_score and new.ai_authenticity_pct = c.authenticity_pct
      end
  ) then
    open_fields := open_fields || result_fields;
  end if;

  if to_jsonb(new) - open_fields is distinct from to_jsonb(old) - open_fields then
    raise exception 'only the system changes this field of a listing in %', old.status using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger listings_system_fields_guard before insert or update on public.listings
  for each row execute function app.listings_system_fields_guard();

-- 3. ---------------------------------------------------------------------------
-- The policy of 0021 showed whole rows, with the hash of the password; to an
-- administrator everybody's. `Me` and the user detail need only this much.
drop policy auth_accounts_select on public.auth_accounts;

-- Reads as the system for one query, as app.public_profile (0004) does.
create or replace function app.sign_in_methods(person uuid)
returns table (providers text[], has_password boolean)
language plpgsql set search_path = '' as $$
declare
  caller text := coalesce(current_setting('app.actor', true), '');
begin
  if not (app.is_system() or app.is_admin() or coalesce(person = app.current_user_id(), false)) then
    return;
  end if;
  perform set_config('app.actor', 'system', true);
  return query
    select coalesce(array_agg(distinct a.provider_id::text), '{}'),
           coalesce(bool_or(a.provider_id = 'credential' and a.password is not null), false)
    from public.auth_accounts a where a.user_id = person;
  perform set_config('app.actor', caller, true);
end $$;

revoke execute on function app.sign_in_methods(uuid) from public;
grant execute on function app.sign_in_methods(uuid) to solecheck_app;

-- 4. ---------------------------------------------------------------------------
-- The only entries that are not written by the system. Whatever else the log
-- says, no request on behalf of a user could have made it up.
drop policy audit_log_insert on public.audit_log;
create policy audit_log_seller_insert on public.audit_log for insert
  with check (actor_id = app.current_user_id()
    and action = 'ai_check.submit' and target_type = 'listing' and data is null
    and exists (select 1 from public.listings l where l.id = target_id and l.seller_id = app.current_user_id()));
create policy audit_log_admin_insert on public.audit_log for insert
  with check (actor_id = app.current_user_id() and app.is_admin()
    and (action, target_type) in (
      ('ai_check.review', 'ai_check'),
      ('report.resolve', 'message_report'),
      ('iban.decrypt', 'payout_request'),
      ('product.create', 'product'),
      ('product.update', 'product')));
