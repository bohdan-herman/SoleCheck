-- =============================================================================
-- Migration 0011 (M5.2) — orders and payments (architecture.md § 5.7–5.9, § 6.2).
--
--  1. Order numbers from a sequence: SC-10001 and on. A checkout that fails
--     uses its number up; numbers are unique, not without gaps.
--  2. Only the system writes payments and creates orders. The policies of 0002
--     also let a buyer do it, which no route has ever needed.
--  3. A seller sees an order only if it was really paid: a payment that came
--     after the reservation was lost is refunded and never becomes their sale.
--  4. The state machine of § 6.2 as a trigger, like the one of listings.
--  5. An index for payments whose time is up.
--  6. `app.chat_listing` gets a new name. 0010 changed what it returns, and the
--     shadow database of `db:check` keeps `app` between runs: there 0007 could
--     not replace the changed function with its own.
-- =============================================================================

-- 1. ---------------------------------------------------------------------------
create sequence public.order_number_seq as bigint start with 10001;
grant usage on sequence public.order_number_seq to solecheck_app;
alter table public.orders alter column number set default nextval('public.order_number_seq'::regclass);

-- 2. ---------------------------------------------------------------------------
drop policy payments_insert on public.payments;
drop policy payments_update on public.payments;
drop policy orders_insert on public.orders;
drop policy order_items_insert on public.order_items;

-- 3. ---------------------------------------------------------------------------
drop policy orders_select on public.orders;
create policy orders_select on public.orders for select
  using (buyer_id = app.current_user_id()
         or (seller_id = app.current_user_id() and payment_status <> 'pending' and paid_at is not null)
         or app.is_admin());
drop policy orders_update on public.orders;
create policy orders_update on public.orders for update
  using (buyer_id = app.current_user_id()
         or (seller_id = app.current_user_id() and payment_status <> 'pending' and paid_at is not null)
         or app.is_admin())
  with check (buyer_id = app.current_user_id()
              or (seller_id = app.current_user_id() and payment_status <> 'pending' and paid_at is not null)
              or app.is_admin());

-- 4. ---------------------------------------------------------------------------
create or replace function app.orders_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.number, new.buyer_id, new.seller_id, new.payment_id, new.items_czk, new.shipping_czk, new.fee_czk, new.total_czk)
     is distinct from
     (old.number, old.buyer_id, old.seller_id, old.payment_id, old.items_czk, old.shipping_czk, old.fee_czk, old.total_czk) then
    raise exception 'the parties and the amounts of an order do not change' using errcode = 'P0001';
  end if;
  if new.status = old.status and new.payment_status = old.payment_status then
    return new;
  end if;

  if (old.status, old.payment_status, new.status, new.payment_status) not in (
    ('new',       'pending', 'new',       'paid'),
    ('new',       'pending', 'cancelled', 'pending'),
    ('new',       'paid',    'shipped',   'paid'),
    ('shipped',   'paid',    'delivered', 'paid'),
    ('new',       'paid',    'cancelled', 'refunded'),
    ('shipped',   'paid',    'cancelled', 'refunded'),
    -- Paid after the reservation was lost, before or after the order was cancelled for it.
    ('new',       'pending', 'cancelled', 'refunded'),
    ('cancelled', 'pending', 'cancelled', 'refunded')
  ) then
    raise exception 'order transition %/% -> %/% is not allowed',
      old.status, old.payment_status, new.status, new.payment_status using errcode = 'P0001';
  end if;

  if (new.payment_status <> old.payment_status or new.status = 'cancelled')
     and not (app.is_system() or app.is_admin()) then
    raise exception 'money and cancellations of an order are up to the system or an admin' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger orders_guard
  before update on public.orders
  for each row execute function app.orders_guard();

-- 5. ---------------------------------------------------------------------------
create index payments_unfinished_idx on public.payments (expires_at)
  where status in ('requires_payment', 'processing');

-- 6. ---------------------------------------------------------------------------
drop function if exists app.conversation_listing(uuid);
alter function app.chat_listing(uuid) rename to conversation_listing;
