-- =============================================================================
-- Migration 0021 (M8.2) — one's own ways to sign in (architecture.md § 5.2).
--
-- 0020 left `auth_accounts` to the system alone, but it is read for a user in
-- one case: `Me` and the user detail of the administration say which ways to
-- sign in an account has, and whether it has a password. So the owner and an
-- administrator read these rows. Only the system writes them, as before, and
-- the other tables of Better Auth stay with the system.
-- =============================================================================

create policy auth_accounts_select on public.auth_accounts for select
  using (user_id = app.current_user_id() or app.is_admin());
