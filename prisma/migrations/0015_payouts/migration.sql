-- =============================================================================
-- Migration 0015 (M6.4, M6.5) — payout requests (architecture.md § 5.15, § 6.3,
-- § 8.4).
--
-- 1. The request keeps what may be shown of its bank account. Until now only
--    the encrypted number was there, and a list cannot be made of that.
-- 2. The state machine of § 6.3, and nothing else about a request ever changes.
-- 3. The money of a request leaves the wallet or comes back, never both.
-- 4. Only the system writes requests: money moves with every one of them.
-- 5. Indexes for the lists.
-- =============================================================================

-- 1. ---------------------------------------------------------------------------
-- Requests could not be made before this migration: rows can only be test data.
alter table public.payout_requests
  add column iban_last4     char(4)      not null default '0000',
  add column account_holder varchar(100) not null default '-';
alter table public.payout_requests
  alter column iban_last4 drop default,
  alter column account_holder drop default;

-- 2. ---------------------------------------------------------------------------
alter table public.payout_requests
  add constraint payout_requests_decision_ck check (
    (status = 'requested') = (decided_at is null) and (decided_at is null) = (decided_by is null)),
  add constraint payout_requests_paid_ck check (
    (status = 'paid') = (paid_at is not null) and (bank_reference is null or status = 'paid')),
  add constraint payout_requests_rejected_ck check ((status = 'rejected') = (reject_reason is not null));

create or replace function app.payout_requests_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'requested' then
      raise exception 'a payout starts as requested, not %', new.status using errcode = 'P0001';
    end if;
    return new;
  end if;

  if (new.id, new.user_id, new.amount_czk, new.iban_snapshot_encrypted, new.iban_last4, new.account_holder,
      new.idempotency_key, new.created_at)
     is distinct from
     (old.id, old.user_id, old.amount_czk, old.iban_snapshot_encrypted, old.iban_last4, old.account_holder,
      old.idempotency_key, old.created_at) then
    raise exception 'whose a payout is, how much and where to does not change' using errcode = 'P0001';
  end if;

  -- The only updates are decisions; `paid` and `rejected` are the end.
  if (old.status, new.status) not in (
    ('requested', 'approved'),
    ('requested', 'paid'),
    ('requested', 'rejected'),
    ('approved',  'paid'),
    ('approved',  'rejected')
  ) then
    raise exception 'payout transition % -> % is not allowed', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger payout_requests_guard
  before insert or update on public.payout_requests
  for each row execute function app.payout_requests_guard();

-- 3. ---------------------------------------------------------------------------
-- As ledger_transactions_sale_end_key for orders (0013).
create unique index ledger_transactions_payout_end_key on public.ledger_transactions (payout_request_id)
  where kind in ('payout_paid', 'payout_rejected');

-- 4. ---------------------------------------------------------------------------
-- They would let a user ask for money that is not set aside, and an admin mark it as paid, past the ledger.
drop policy payout_requests_insert on public.payout_requests;
drop policy payout_requests_admin_update on public.payout_requests;

-- 5. ---------------------------------------------------------------------------
drop index public.payout_requests_user_id_created_at_idx;
create index payout_requests_user_id_created_at_id_idx
  on public.payout_requests (user_id, created_at desc, id desc);
-- For an admin: what waits for them, the longest waiting first, and what is done, the newest first.
drop index public.payout_requests_open_idx;
create index payout_requests_open_idx on public.payout_requests (created_at, id)
  where status in ('requested', 'approved');
create index payout_requests_closed_idx on public.payout_requests (created_at desc, id desc)
  where status in ('paid', 'rejected');
