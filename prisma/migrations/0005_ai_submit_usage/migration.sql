-- =============================================================================
-- Migration 0005 (M3.4) — how many AI checks have been asked for
-- (architecture.md § 13.3: 20 per seller and hour, AI_DAILY_CAP for everyone).
--
-- Every submit writes `ai_check.submit` into the append-only audit log, and
-- that is what counts. Rows of `ai_checks` would not do: they go away with
-- their listing, so submitting and deleting would give the budget back.
--
-- A seller may read neither the audit log nor other people's checks, so this
-- function counts as the system actor for the length of one query and returns
-- numbers only (same construction as app.public_profile, 0004).
-- =============================================================================

create index audit_log_ai_submits_idx on public.audit_log (created_at) where action = 'ai_check.submit';

create or replace function app.ai_submit_usage(seller uuid)
returns table (
  seller_last_hour integer,
  -- Seconds until the oldest of them falls out of the hour; null without any.
  seller_retry_after integer,
  today integer,
  -- Seconds until midnight in Prague, when the daily count starts again.
  tomorrow_after integer
)
language plpgsql set search_path = '' as $$
declare
  caller text := coalesce(current_setting('app.actor', true), '');
  today_start timestamptz := date_trunc('day', now(), 'Europe/Prague');
  tomorrow_start timestamptz :=
    (date_trunc('day', now() at time zone 'Europe/Prague') + interval '1 day') at time zone 'Europe/Prague';
begin
  -- One submit at a time: the next one counts after this one has committed,
  -- so the cap holds exactly. Submits are rare and the transaction is short.
  perform pg_advisory_xact_lock(3005);
  perform set_config('app.actor', 'system', true);
  return query
    select
      count(*) filter (where a.actor_id = seller and a.created_at > now() - interval '1 hour')::integer,
      ceil(extract(epoch from
        min(a.created_at) filter (where a.actor_id = seller and a.created_at > now() - interval '1 hour')
        + interval '1 hour' - now()))::integer,
      count(*) filter (where a.created_at >= today_start)::integer,
      ceil(extract(epoch from tomorrow_start - now()))::integer
    from public.audit_log a
    where a.action = 'ai_check.submit'
      and a.created_at >= least(today_start, now() - interval '1 hour');
  perform set_config('app.actor', caller, true);
end $$;

revoke execute on function app.ai_submit_usage(uuid) from public;
grant execute on function app.ai_submit_usage(uuid) to solecheck_app;
