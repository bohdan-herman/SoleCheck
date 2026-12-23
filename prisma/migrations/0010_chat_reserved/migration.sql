-- =============================================================================
-- Migration 0010 (M5.1) — the card of a pair in the chat knows a reservation
-- (api.yaml `Conversation.listing.isReserved`).
--
-- Only whether somebody is paying right now; never who. The rest is the
-- function of 0007 word for word: a new column needs DROP and CREATE.
-- =============================================================================

drop function app.chat_listing(uuid);

create function app.chat_listing(conversation uuid)
returns table (
  id uuid, brand text, model text, colorway text, size_eu double precision, price_czk integer,
  status text, is_reserved boolean, thumb_key text, ai_condition_score integer
)
language plpgsql set search_path = '' as $$
declare
  caller_actor text := coalesce(current_setting('app.actor', true), '');
  target uuid;
  is_seller boolean;
begin
  -- Still as the caller: their policies decide whether there is a conversation at all.
  select c.listing_id, c.seller_id = app.current_user_id() into target, is_seller
  from public.conversations c
  where c.id = conversation and app.current_user_id() in (c.buyer_id, c.seller_id);
  if target is null then
    return;
  end if;
  perform set_config('app.actor', 'system', true);
  return query
    select l.id, p.brand::text, p.model::text, p.colorway::text, l.size_eu::double precision, l.price_czk,
           case when is_seller or l.status in ('active', 'sold') then l.status::text else 'withdrawn' end,
           l.status = 'active' and coalesce(l.reserved_until > now(), false),
           case when is_seller or l.status in ('active', 'sold') then (
             select ph.thumb_url::text from public.listing_photos ph
             where ph.listing_id = l.id order by ph.position limit 1) end,
           l.ai_condition_score::integer
    from public.listings l join public.products p on p.id = l.product_id
    where l.id = target;
  perform set_config('app.actor', caller_actor, true);
end $$;

revoke execute on function app.chat_listing(uuid) from public;
grant execute on function app.chat_listing(uuid) to solecheck_app;
