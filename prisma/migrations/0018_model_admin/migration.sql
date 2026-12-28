-- =============================================================================
-- Migration 0018 (M7.2) — models can be edited (architecture.md §§ 5.3, 5.8).
-- =============================================================================

-- «DD1391-100», «dd1391 100» and «DD1391100» are one SKU: the same comparison as
-- `comparableSku` of the AI rules (letters, digits, spaces and dashes are all
-- that api.yaml allows in one).
create unique index products_sku_comparable_key
  on public.products (upper(regexp_replace(sku, '[^A-Za-z0-9]', '', 'g')));

-- What the pair was called when it was ordered: an administrator who edits a
-- model must not change what somebody has bought.
alter table public.order_items
  add column brand varchar(50),
  add column model varchar(100),
  add column colorway varchar(100);

-- FORCE RLS holds for the owner of the tables as well.
select set_config('app.actor', 'system', true);
update public.order_items i
set brand = p.brand, model = p.model, colorway = p.colorway
from public.listings l
join public.products p on p.id = l.product_id
where l.id = i.listing_id;

alter table public.order_items
  alter column brand set not null,
  alter column model set not null,
  alter column colorway set not null;
