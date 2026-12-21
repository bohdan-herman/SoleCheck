-- =============================================================================
-- Migration 0002 (M0.5) — request-context functions, Row Level Security as the
-- second line of defence (architecture.md § 10.4, ADR-06) and integrity
-- triggers (§ 5, § 6.1, § 8).
--
-- The service layer is the primary protection; these policies make one
-- forgotten check unable to reveal other users' conversations, addresses,
-- phones or IBANs. Every function schema-qualifies every object
-- (search_path = '').
--
-- Actor settings (transaction-local, set by withRequestContext /
-- withSystemContext in apps/api/src/server/db/request-context.ts):
--   app.user_id — the signed-in user · app.role — their role, read from the
--   database on every request · app.actor = 'system' — Queue, webhook, Cron.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Request context helpers
-- -----------------------------------------------------------------------------

-- Prisma manages only the public schema: its shadow database keeps `app` between
-- runs of `db:check`, so the functions below are created idempotently.
create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to solecheck_app;
alter default privileges in schema app revoke execute on functions from public;

create or replace function app.current_user_id() returns uuid
language sql stable set search_path = '' as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

create or replace function app.is_admin() returns boolean
language sql stable set search_path = '' as $$
  select app.current_user_id() is not null
     and coalesce(current_setting('app.role', true), '') = 'admin'
$$;

create or replace function app.is_system() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(current_setting('app.actor', true), '') = 'system'
$$;

-- Conversations with at least one reported message: the only ones an admin
-- may read, and only through the report (§ 5.11, § 11.2). SECURITY DEFINER so
-- the messages policy can use it without recursing into itself.
create or replace function app.is_reported_conversation(conversation uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.messages m where m.conversation_id = conversation and m.reported
  )
$$;

revoke execute on function app.current_user_id(), app.is_admin(), app.is_system(),
  app.is_reported_conversation(uuid) from public;
grant execute on function app.current_user_id(), app.is_admin(), app.is_system(),
  app.is_reported_conversation(uuid) to solecheck_app;

-- -----------------------------------------------------------------------------
-- 2. Row Level Security (ENABLE + FORCE: the owner is held to it as well)
-- -----------------------------------------------------------------------------
-- System work may do anything on every table (one `*_system` policy each).
-- Not covered: auth_* (Better Auth looks sessions up before a user is known,
-- § 5.2) and stripe_events (system only, by grant and code).

alter table public.users enable row level security;
alter table public.users force row level security;
alter table public.products enable row level security;
alter table public.products force row level security;
alter table public.listings enable row level security;
alter table public.listings force row level security;
alter table public.listing_photos enable row level security;
alter table public.listing_photos force row level security;
alter table public.ai_checks enable row level security;
alter table public.ai_checks force row level security;
alter table public.orders enable row level security;
alter table public.orders force row level security;
alter table public.order_items enable row level security;
alter table public.order_items force row level security;
alter table public.payments enable row level security;
alter table public.payments force row level security;
alter table public.conversations enable row level security;
alter table public.conversations force row level security;
alter table public.messages enable row level security;
alter table public.messages force row level security;
alter table public.message_reports enable row level security;
alter table public.message_reports force row level security;
alter table public.push_tokens enable row level security;
alter table public.push_tokens force row level security;
alter table public.ledger_accounts enable row level security;
alter table public.ledger_accounts force row level security;
alter table public.ledger_transactions enable row level security;
alter table public.ledger_transactions force row level security;
alter table public.ledger_entries enable row level security;
alter table public.ledger_entries force row level security;
alter table public.payout_details enable row level security;
alter table public.payout_details force row level security;
alter table public.payout_requests enable row level security;
alter table public.payout_requests force row level security;
alter table public.idempotency_keys enable row level security;
alter table public.idempotency_keys force row level security;
alter table public.audit_log enable row level security;
alter table public.audit_log force row level security;

-- 5.1 users: own row and admin. Other users' public profile goes through a DTO.
create policy users_system on public.users for all using (app.is_system()) with check (app.is_system());
create policy users_select on public.users for select
  using (id = app.current_user_id() or app.is_admin());
create policy users_update on public.users for update
  using (id = app.current_user_id() or app.is_admin())
  with check (id = app.current_user_id() or app.is_admin());

-- 5.3 products: everyone reads (anonymous too); admin writes.
create policy products_system on public.products for all using (app.is_system()) with check (app.is_system());
create policy products_select on public.products for select using (true);
create policy products_admin_insert on public.products for insert with check (app.is_admin());
create policy products_admin_update on public.products for update using (app.is_admin()) with check (app.is_admin());

-- 5.4 listings: active and sold are public; the seller sees and edits own; admin all.
create policy listings_system on public.listings for all using (app.is_system()) with check (app.is_system());
create policy listings_select on public.listings for select
  using (status in ('active', 'sold') or seller_id = app.current_user_id() or app.is_admin());
create policy listings_insert on public.listings for insert
  with check (seller_id = app.current_user_id() and status = 'draft');
create policy listings_update on public.listings for update
  using (seller_id = app.current_user_id() or app.is_admin())
  with check (seller_id = app.current_user_id() or app.is_admin());
create policy listings_delete on public.listings for delete
  using (seller_id = app.current_user_id() and status in ('draft', 'rejected', 'withdrawn'));

-- 5.5 listing_photos: visible with the listing; the seller changes them only
-- before a check starts (draft/rejected/withdrawn); admin too.
create policy listing_photos_system on public.listing_photos for all
  using (app.is_system()) with check (app.is_system());
create policy listing_photos_select on public.listing_photos for select
  using (exists (select 1 from public.listings l where l.id = listing_id));
create policy listing_photos_write on public.listing_photos for all
  using (app.is_admin() or exists (
    select 1 from public.listings l
    where l.id = listing_id and l.seller_id = app.current_user_id()
      and l.status in ('draft', 'rejected', 'withdrawn')))
  with check (app.is_admin() or exists (
    select 1 from public.listings l
    where l.id = listing_id and l.seller_id = app.current_user_id()
      and l.status in ('draft', 'rejected', 'withdrawn')));

-- 5.6 ai_checks: the current check of a public listing; all checks of own
-- listings (the service hides numbers while unresolved, D2-10); admin all.
-- The seller queues a check on submit and may withdraw it while queued.
create policy ai_checks_system on public.ai_checks for all using (app.is_system()) with check (app.is_system());
create policy ai_checks_select on public.ai_checks for select
  using (app.is_admin() or exists (
    select 1 from public.listings l
    where l.id = listing_id
      and (l.seller_id = app.current_user_id()
           or (l.status in ('active', 'sold') and l.current_ai_check_id = ai_checks.id))));
create policy ai_checks_seller_insert on public.ai_checks for insert
  with check (status = 'queued' and exists (
    select 1 from public.listings l where l.id = listing_id and l.seller_id = app.current_user_id()));
create policy ai_checks_seller_unsubmit on public.ai_checks for update
  using (status = 'queued' and exists (
    select 1 from public.listings l where l.id = listing_id and l.seller_id = app.current_user_id()))
  with check (status = 'failed');
create policy ai_checks_admin_update on public.ai_checks for update using (app.is_admin()) with check (app.is_admin());

-- 5.7 orders: the buyer; the seller only once paid (unpaid carts stay
-- invisible to them); admin all.
create policy orders_system on public.orders for all using (app.is_system()) with check (app.is_system());
create policy orders_select on public.orders for select
  using (buyer_id = app.current_user_id()
         or (seller_id = app.current_user_id() and payment_status <> 'pending')
         or app.is_admin());
create policy orders_insert on public.orders for insert with check (buyer_id = app.current_user_id());
create policy orders_update on public.orders for update
  using (buyer_id = app.current_user_id()
         or (seller_id = app.current_user_id() and payment_status <> 'pending')
         or app.is_admin())
  with check (buyer_id = app.current_user_id()
              or (seller_id = app.current_user_id() and payment_status <> 'pending')
              or app.is_admin());

-- 5.8 order_items: as their order.
create policy order_items_system on public.order_items for all
  using (app.is_system()) with check (app.is_system());
create policy order_items_select on public.order_items for select
  using (exists (select 1 from public.orders o where o.id = order_id));
create policy order_items_insert on public.order_items for insert
  with check (exists (select 1 from public.orders o where o.id = order_id and o.buyer_id = app.current_user_id()));

-- 5.9 payments: the buyer and admin.
create policy payments_system on public.payments for all using (app.is_system()) with check (app.is_system());
create policy payments_select on public.payments for select
  using (buyer_id = app.current_user_id() or app.is_admin());
create policy payments_insert on public.payments for insert with check (buyer_id = app.current_user_id());
create policy payments_update on public.payments for update
  using (buyer_id = app.current_user_id()) with check (buyer_id = app.current_user_id());

-- 5.11 conversations: the two participants; admin only conversations with a report.
create policy conversations_system on public.conversations for all
  using (app.is_system()) with check (app.is_system());
create policy conversations_select on public.conversations for select
  using (app.current_user_id() in (buyer_id, seller_id)
         or (app.is_admin() and app.is_reported_conversation(id)));
create policy conversations_insert on public.conversations for insert
  with check (buyer_id = app.current_user_id());
create policy conversations_update on public.conversations for update
  using (app.current_user_id() in (buyer_id, seller_id))
  with check (app.current_user_id() in (buyer_id, seller_id));

-- 5.12 messages: participants; admin only in reported conversations (the
-- report screen shows up to 5 messages around the reported one).
create policy messages_system on public.messages for all using (app.is_system()) with check (app.is_system());
create policy messages_select on public.messages for select
  using (exists (select 1 from public.conversations c
                 where c.id = conversation_id and app.current_user_id() in (c.buyer_id, c.seller_id))
         or (app.is_admin() and app.is_reported_conversation(conversation_id)));
create policy messages_insert on public.messages for insert
  with check (sender_id = app.current_user_id() and exists (
    select 1 from public.conversations c
    where c.id = conversation_id and app.current_user_id() in (c.buyer_id, c.seller_id)));
create policy messages_update on public.messages for update
  using (exists (select 1 from public.conversations c
                 where c.id = conversation_id and app.current_user_id() in (c.buyer_id, c.seller_id))
         or (app.is_admin() and app.is_reported_conversation(conversation_id)))
  with check (exists (select 1 from public.conversations c
                      where c.id = conversation_id and app.current_user_id() in (c.buyer_id, c.seller_id))
              or (app.is_admin() and app.is_reported_conversation(conversation_id)));

-- 5.13 message_reports: the reporter and admin.
create policy message_reports_system on public.message_reports for all
  using (app.is_system()) with check (app.is_system());
create policy message_reports_select on public.message_reports for select
  using (reporter_id = app.current_user_id() or app.is_admin());
create policy message_reports_insert on public.message_reports for insert
  with check (reporter_id = app.current_user_id());
create policy message_reports_admin_update on public.message_reports for update
  using (app.is_admin()) with check (app.is_admin());

-- 5.14 push_tokens: the owner only.
create policy push_tokens_system on public.push_tokens for all using (app.is_system()) with check (app.is_system());
create policy push_tokens_owner on public.push_tokens for all
  using (user_id = app.current_user_id()) with check (user_id = app.current_user_id());

-- 5.15 wallet: sellers read their own accounts, entries and transactions;
-- admin reads all; only the wallet service writes (system context).
create policy ledger_accounts_system on public.ledger_accounts for all
  using (app.is_system()) with check (app.is_system());
create policy ledger_accounts_select on public.ledger_accounts for select
  using (owner_id = app.current_user_id() or app.is_admin());

create policy ledger_entries_system on public.ledger_entries for all
  using (app.is_system()) with check (app.is_system());
create policy ledger_entries_select on public.ledger_entries for select
  using (app.is_admin() or exists (
    select 1 from public.ledger_accounts a where a.id = account_id and a.owner_id = app.current_user_id()));

create policy ledger_transactions_system on public.ledger_transactions for all
  using (app.is_system()) with check (app.is_system());
create policy ledger_transactions_select on public.ledger_transactions for select
  using (app.is_admin() or exists (
    select 1 from public.ledger_entries e
    join public.ledger_accounts a on a.id = e.account_id
    where e.transaction_id = ledger_transactions.id and a.owner_id = app.current_user_id()));

create policy payout_details_system on public.payout_details for all
  using (app.is_system()) with check (app.is_system());
create policy payout_details_owner on public.payout_details for all
  using (user_id = app.current_user_id()) with check (user_id = app.current_user_id());
create policy payout_details_admin_select on public.payout_details for select using (app.is_admin());

create policy payout_requests_system on public.payout_requests for all
  using (app.is_system()) with check (app.is_system());
create policy payout_requests_select on public.payout_requests for select
  using (user_id = app.current_user_id() or app.is_admin());
create policy payout_requests_insert on public.payout_requests for insert
  with check (user_id = app.current_user_id() and status = 'requested');
create policy payout_requests_admin_update on public.payout_requests for update
  using (app.is_admin()) with check (app.is_admin());

-- 5.16 idempotency_keys: the owner only.
create policy idempotency_keys_system on public.idempotency_keys for all
  using (app.is_system()) with check (app.is_system());
create policy idempotency_keys_owner on public.idempotency_keys for all
  using (user_id = app.current_user_id()) with check (user_id = app.current_user_id());

-- 5.17 audit_log: admin reads; entries are written by admins, by users about
-- their own actions (account deletion) and by the system.
create policy audit_log_system on public.audit_log for all using (app.is_system()) with check (app.is_system());
create policy audit_log_select on public.audit_log for select using (app.is_admin());
create policy audit_log_insert on public.audit_log for insert
  with check (actor_id = app.current_user_id());

-- -----------------------------------------------------------------------------
-- 3. Integrity triggers (hold for every actor, the owner included)
-- -----------------------------------------------------------------------------

-- 3a. listings_status_guard: the state machine of § 6.1.
--     Who may move a listing (seller / system / admin) is mirrored from the
--     table in § 6.1: active, rejected and sold are never set by the seller.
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
       (old.status = 'draft'     and new.status = 'checking')
    or (old.status = 'checking'  and new.status in ('active', 'rejected', 'draft'))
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

create trigger listings_status_guard
  before insert or update of status on public.listings
  for each row execute function app.listings_status_guard();

-- 3b. ledger_balanced: the entries of every ledger transaction sum to 0 and
--     there are at least two (§ 8.1). Deferred to COMMIT, so the wallet
--     service inserts the entries of one transaction one by one.
create or replace function app.ledger_balanced() returns trigger
language plpgsql set search_path = '' as $$
declare
  total bigint;
  entries integer;
begin
  select coalesce(sum(e.amount_czk), 0), count(*) into total, entries
  from public.ledger_entries e where e.transaction_id = new.transaction_id;
  if total <> 0 or entries < 2 then
    raise exception 'ledger transaction % is unbalanced (sum %, % entries)', new.transaction_id, total, entries
      using errcode = 'P0001';
  end if;
  return null;
end $$;

create constraint trigger ledger_balanced
  after insert on public.ledger_entries
  deferrable initially deferred
  for each row execute function app.ledger_balanced();

-- 3c. Append-only journals: the ledger and the audit log are never changed or
--     deleted; corrections are new `adjustment` transactions (§ 8.3).
create or replace function app.forbid_update_delete() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'table %.% is append-only', tg_table_schema, tg_table_name using errcode = 'P0001';
end $$;

create trigger ledger_entries_append_only before update or delete on public.ledger_entries
  for each row execute function app.forbid_update_delete();
create trigger ledger_transactions_append_only before update or delete on public.ledger_transactions
  for each row execute function app.forbid_update_delete();
create trigger audit_log_append_only before update or delete on public.audit_log
  for each row execute function app.forbid_update_delete();

-- 3d. Messages cannot be edited (§ 5.12): only read_at, reported and hidden_at change.
create or replace function app.messages_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.body is distinct from old.body
     or new.image_url is distinct from old.image_url
     or new.sender_id is distinct from old.sender_id
     or new.conversation_id is distinct from old.conversation_id
     or new.client_message_id is distinct from old.client_message_id
     or new.created_at is distinct from old.created_at then
    raise exception 'messages cannot be edited' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger messages_immutable before update on public.messages
  for each row execute function app.messages_immutable();

-- 3e. Roles change only by an admin (never their own role) or by the system
--     (the first-admin script, § 10.4).
create or replace function app.users_role_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.role is distinct from old.role then
    if not (app.is_system() or (app.is_admin() and old.id <> app.current_user_id())) then
      raise exception 'role changes need another admin or the system' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

create trigger users_role_guard before update of role on public.users
  for each row execute function app.users_role_guard();
