-- =============================================================================
-- Migration 0016 (M6.7) — the nightly reconciliation of the ledger
-- (architecture.md § 5.15, § 8.1).
--
-- One row a night: it keeps the Cron, which runs every 5 minutes, from doing
-- the same night twice, and tells the admins what was found.
-- =============================================================================

create table public.ledger_checks (
  night      date           not null,
  mismatches integer        not null,
  checked_at timestamptz(6) not null default now(),
  constraint ledger_checks_pkey primary key (night),
  constraint ledger_checks_mismatches_ck check (mismatches >= 0)
);

alter table public.ledger_checks enable row level security;
alter table public.ledger_checks force row level security;

create policy ledger_checks_system on public.ledger_checks for all
  using (app.is_system()) with check (app.is_system());
create policy ledger_checks_admin_select on public.ledger_checks for select using (app.is_admin());

-- What a night has found is never changed or deleted.
grant select, insert on public.ledger_checks to solecheck_app;
