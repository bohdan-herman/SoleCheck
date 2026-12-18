import { afterAll, describe, expect, it } from 'vitest';
import { testPrisma } from '../../test/db.ts';

/** plan.md M0.4: the runtime role owns nothing, bypasses nothing and has DML only. */
describe('runtime role solecheck_app', () => {
  const prisma = testPrisma();
  afterAll(() => prisma.$disconnect());

  it('is the connected role, without superuser or BYPASSRLS', async () => {
    const [role] = await prisma.$queryRaw<{ name: string; superuser: boolean; bypassrls: boolean }[]>`
      select rolname as name, rolsuper as superuser, rolbypassrls as bypassrls
      from pg_roles where rolname = current_user`;
    expect(role).toEqual({ name: 'solecheck_app', superuser: false, bypassrls: false });
  });

  it('owns no tables, sequences or functions', async () => {
    const [row] = await prisma.$queryRaw<{ owned: bigint }[]>`
      select count(*) as owned from pg_class c join pg_roles r on r.oid = c.relowner
      where r.rolname = current_user`;
    expect(row?.owned).toBe(0n);
    const [fn] = await prisma.$queryRaw<{ owned: bigint }[]>`
      select count(*) as owned from pg_proc p join pg_roles r on r.oid = p.proowner
      where r.rolname = current_user`;
    expect(fn?.owned).toBe(0n);
  });

  it('cannot run DDL', async () => {
    await expect(prisma.$executeRaw`create table public.not_allowed (id int)`).rejects.toThrow(
      /permission denied/,
    );
    await expect(prisma.$executeRaw`alter table public.listings add column x int`).rejects.toThrow(
      /must be owner|permission denied/,
    );
  });

  it('has only DML privileges on application tables', async () => {
    const rows = await prisma.$queryRaw<{ table: string; privilege: string }[]>`
      select t.tablename as "table", p.privilege
      from pg_tables t
      cross join unnest(array['TRUNCATE', 'REFERENCES', 'TRIGGER']) as p(privilege)
      where t.schemaname = 'public'
        and has_table_privilege(current_user, format('public.%I', t.tablename), p.privilege)`;
    expect(rows).toEqual([]);
  });

  it('cannot read the migrations table', async () => {
    await expect(prisma.$queryRaw`select count(*) from public._prisma_migrations`).rejects.toThrow(
      /permission denied/,
    );
  });

  it('cannot change or delete append-only rows by grant', async () => {
    const rows = await prisma.$queryRaw<{ table: string }[]>`
      select t as "table" from unnest(array['ledger_entries', 'ledger_transactions', 'audit_log']) as t
      where has_table_privilege(current_user, 'public.' || t, 'UPDATE')
         or has_table_privilege(current_user, 'public.' || t, 'DELETE')`;
    expect(rows).toEqual([]);
  });
});
