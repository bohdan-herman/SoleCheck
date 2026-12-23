-- =============================================================================
-- Migration 0008 (M4.2) — photos in messages (architecture.md § 5.12, § 12).
--
-- `messages.image_url` is what decides who may see a photo, so a key belongs
-- to the conversation it is sent in, and to one message only: hiding that
-- message must hide the photo, whatever else is sent later.
-- =============================================================================

alter table public.messages
  add constraint messages_image_key_ck
  check (image_url is null or starts_with(image_url, 'chat/' || conversation_id::text || '/'));

-- Also serves `GET /media/{key}` and the daily search for photos nobody has sent.
create unique index messages_image_url_key on public.messages (image_url) where image_url is not null;
