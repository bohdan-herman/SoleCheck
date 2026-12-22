-- =============================================================================
-- Migration 0004 (M2.4) — the public side of a user (api.yaml `PublicUser`).
--
-- RLS lets a request read only its own `users` row, while a listing shows its
-- seller's name to everyone. This function is the single opening: it returns
-- three columns and nothing else, so e-mail, phone or role cannot follow by a
-- careless SELECT.
--
-- It reads as the system actor for the length of one query. Not SECURITY
-- DEFINER: `users` has FORCE ROW LEVEL SECURITY, so that would work only where
-- the owner role happens to have BYPASSRLS. Not `SET app.actor` in the
-- function header either: Postgres lets only a superuser store a custom
-- setting there. An error aborts the transaction and the setting with it.
-- =============================================================================

create or replace function app.public_profile(profile_id uuid)
returns table (id uuid, name text, member_since_year integer)
language plpgsql set search_path = '' as $$
declare
  caller text := coalesce(current_setting('app.actor', true), '');
begin
  perform set_config('app.actor', 'system', true);
  return query
    select u.id, u.name::text, extract(year from u.created_at at time zone 'Europe/Prague')::integer
    from public.users u where u.id = profile_id;
  perform set_config('app.actor', caller, true);
end $$;

revoke execute on function app.public_profile(uuid) from public;
grant execute on function app.public_profile(uuid) to solecheck_app;
