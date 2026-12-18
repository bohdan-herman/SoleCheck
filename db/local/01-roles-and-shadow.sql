-- Local Docker only (runs once when the volume is created).
--
-- 1. The runtime role of the Worker with LOGIN and a local-only password. On
--    Neon the first migration creates it NOLOGIN and the author enables login
--    by hand, so no password enters the repository; locally it must exist with
--    LOGIN already so `wrangler dev` (Hyperdrive localConnectionString) and the
--    integration tests can connect. The migration skips its `create role`.
create role solecheck_app login password 'solecheck_app_local'
  nosuperuser nobypassrls nocreatedb nocreaterole noinherit;

-- 2. Shadow database for `prisma migrate dev` / `prisma migrate diff`.
create database solecheck_shadow owner solecheck_owner;
