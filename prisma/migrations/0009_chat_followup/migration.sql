-- =============================================================================
-- Migration 0009 (M4) — conversations nobody has written in, closed reports
-- (architecture.md § 5.11, § 5.13).
-- =============================================================================

-- A buyer who opened a chat and wrote nothing leaves a row the seller cannot
-- see, and it kept the listing from being deleted. The seller of the listing
-- may delete such a conversation, and no other: messages go with their
-- conversation by the cascade, which asks no policy.
grant delete on public.conversations to solecheck_app;
create policy conversations_delete on public.conversations for delete
  using (seller_id = app.current_user_id() and last_message_at is null
         and not exists (select 1 from public.messages m where m.conversation_id = conversations.id));

-- «Vyřízené» of AD3, from the newest; the open ones have message_reports_open_idx.
create index message_reports_closed_idx on public.message_reports (created_at, id) where status <> 'open';
