-- =============================================================================
-- Migration 0013 (M5.6, M5.8, M6.2) — from a paid order to its delivery or its
-- refund (architecture.md § 6.2, § 7.2, § 8).
--
--  1. A refund takes two transactions with Stripe between them, so an order
--     remembers that its money is on its way back, and at whose request.
--     `funds_released_at` says when the seller could start using the money.
--  2. Only the system writes orders. The policy of 0011 also let both sides do
--     it, which no route needs: the services check who is asking.
--  3. The state machine of § 6.2 knows the refund: once it has begun, an order
--     can only be cancelled, and a paid order is not cancelled without it.
--  4. The money of an order goes to the seller or back to the buyer, never
--     both. The services see to it by locking the order; this is the second line.
--  5. Indexes for the lists of orders and for the jobs of Cron.
-- =============================================================================

-- 1. ---------------------------------------------------------------------------
alter table public.orders
  add column refund_started_at   timestamptz(6),
  add column refund_attempts     smallint not null default 0,
  add column refund_requested_by uuid,
  add column refund_relist       boolean,
  add column funds_released_at   timestamptz(6),
  add constraint orders_refund_requested_by_fkey foreign key (refund_requested_by)
    references public.users (id) on delete restrict on update cascade,
  add constraint orders_refund_ck check (
    refund_started_at is null
    or (payment_status = 'paid' and status in ('new', 'shipped') and refund_attempts > 0
        and refund_requested_by is not null and refund_relist is not null)),
  add constraint orders_funds_released_ck check (funds_released_at is null or status = 'delivered');

-- 2. ---------------------------------------------------------------------------
drop policy orders_update on public.orders;

-- 3. ---------------------------------------------------------------------------
create or replace function app.orders_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.number, new.buyer_id, new.seller_id, new.payment_id, new.items_czk, new.shipping_czk, new.fee_czk, new.total_czk)
     is distinct from
     (old.number, old.buyer_id, old.seller_id, old.payment_id, old.items_czk, old.shipping_czk, old.fee_czk, old.total_czk) then
    raise exception 'the parties and the amounts of an order do not change' using errcode = 'P0001';
  end if;
  if old.funds_released_at is not null and new.funds_released_at is distinct from old.funds_released_at then
    raise exception 'money released to a seller stays released' using errcode = 'P0001';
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

  if old.payment_status = 'paid' and (old.refund_started_at is not null) <> (new.payment_status = 'refunded') then
    raise exception 'an order is cancelled when its refund has begun, and only then' using errcode = 'P0001';
  end if;

  if (new.payment_status <> old.payment_status or new.status = 'cancelled')
     and not (app.is_system() or app.is_admin()) then
    raise exception 'money and cancellations of an order are up to the system or an admin' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- 4. ---------------------------------------------------------------------------
create unique index ledger_transactions_sale_end_key on public.ledger_transactions (order_id)
  where kind in ('sale_released', 'sale_refunded');

-- 5. ---------------------------------------------------------------------------
-- With the id at the end, because two orders of one purchase have the same time.
drop index public.orders_buyer_id_created_at_idx;
drop index public.orders_seller_id_created_at_idx;
create index orders_buyer_id_created_at_id_idx on public.orders (buyer_id, created_at desc, id desc);
create index orders_seller_id_created_at_id_idx on public.orders (seller_id, created_at desc, id desc);
create index orders_created_at_id_idx on public.orders (created_at desc, id desc);
-- What an admin looks for among everybody's orders. Partial, because under RLS a comparison of an enum
-- cannot be an index condition (0003).
create index orders_open_idx on public.orders (created_at desc, id desc)
  where payment_status = 'paid' and status in ('new', 'shipped');
create index orders_refunded_idx on public.orders (created_at desc, id desc) where payment_status = 'refunded';
create index orders_refund_unfinished_idx on public.orders (updated_at) where refund_started_at is not null;
create index orders_held_funds_idx on public.orders (delivered_at)
  where status = 'delivered' and funds_released_at is null;
