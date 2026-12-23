-- =============================================================================
-- Migration 0007 (M4.1) — conversations and messages in use
-- (architecture.md § 5.11–5.13, § 11.2).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Which conversations an admin may read
-- -----------------------------------------------------------------------------
-- 0002 made this SECURITY DEFINER over a table with FORCE ROW LEVEL SECURITY.
-- Where the owner role has no BYPASSRLS, the policies apply inside as well,
-- the policy of `messages` calls this function again, and every query of an
-- admin ends with «stack depth limit exceeded». So it reads as the system
-- actor for one query, like app.public_profile (0004); without the caller's id
-- and role the policies inside never get as far as asking here again.
create or replace function app.is_reported_conversation(conversation uuid) returns boolean
language plpgsql set search_path = '' as $$
declare
  caller_actor text := coalesce(current_setting('app.actor', true), '');
  caller_id text := coalesce(current_setting('app.user_id', true), '');
  caller_role text := coalesce(current_setting('app.role', true), '');
  found_one boolean;
begin
  perform set_config('app.actor', 'system', true),
          set_config('app.user_id', '', true), set_config('app.role', '', true);
  select exists (
    select 1 from public.messages m where m.conversation_id = conversation and m.reported
  ) into found_one;
  perform set_config('app.actor', caller_actor, true),
          set_config('app.user_id', caller_id, true), set_config('app.role', caller_role, true);
  return found_one;
end $$;

-- -----------------------------------------------------------------------------
-- 2. The pair a conversation is about
-- -----------------------------------------------------------------------------
-- A buyer keeps the conversation after the listing has left the shop, but RLS
-- then hides its row from them. This is the single opening: only for the two
-- participants, only what the header of a chat shows. A buyer learns that the
-- pair is off sale and nothing about why (a new check, a rejection: D2-10),
-- and gets no key of a photo that is no longer public.
create or replace function app.chat_listing(conversation uuid)
returns table (
  id uuid, brand text, model text, colorway text, size_eu double precision, price_czk integer,
  status text, thumb_key text, ai_condition_score integer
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

-- -----------------------------------------------------------------------------
-- 3. Unread messages
-- -----------------------------------------------------------------------------
-- For `unreadCount` and the badge of the tab. Partial, because the planner can
-- prove `read_at is null` from the query under RLS as well (docs/perf/m2.md);
-- what is read leaves the index, so it stays as small as the unread mail.
create index messages_unread_idx on public.messages (conversation_id, sender_id) where read_at is null;

-- -----------------------------------------------------------------------------
-- 4. The rules of § 5.11–5.13 the policies of 0002 left to the service
-- -----------------------------------------------------------------------------

-- A buyer opens a conversation with the seller of that listing, while it is public.
drop policy conversations_insert on public.conversations;
create policy conversations_insert on public.conversations for insert
  with check (buyer_id = app.current_user_id() and exists (
    select 1 from public.listings l
    where l.id = listing_id and l.seller_id = conversations.seller_id and l.status in ('active', 'sold')));

-- Only the recipient reports a message; the policies of `messages` hide it from strangers.
drop policy message_reports_insert on public.message_reports;
create policy message_reports_insert on public.message_reports for insert
  with check (reporter_id = app.current_user_id() and exists (
    select 1 from public.messages m
    where m.id = message_id and m.sender_id <> app.current_user_id()));

-- The text never changes; who may set the three marks: `read_at` and
-- `reported` anybody but the sender, `hidden_at` an admin.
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
  if app.is_system() then
    return new;
  end if;
  if (new.read_at is distinct from old.read_at or new.reported is distinct from old.reported)
     and old.sender_id = app.current_user_id() then
    raise exception 'only the recipient reads or reports a message' using errcode = 'P0001';
  end if;
  if new.hidden_at is distinct from old.hidden_at and not app.is_admin() then
    raise exception 'only an admin hides a message' using errcode = 'P0001';
  end if;
  return new;
end $$;
