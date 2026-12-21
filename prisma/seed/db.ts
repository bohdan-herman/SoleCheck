import type pg from 'pg';

/**
 * Seeds connect as the OWNER (DATABASE_URL, never the Worker's role) and run
 * every write as system work: with FORCE ROW LEVEL SECURITY the owner is held
 * to the policies as well, and `app.actor = 'system'` is what lets system work
 * through (migration 0002). One transaction per seed: all or nothing.
 */
export async function inSystemTransaction<T>(client: pg.ClientBase, fn: () => Promise<T>): Promise<T> {
  await client.query('begin');
  try {
    await client.query("select set_config('app.actor', 'system', true)");
    const result = await fn();
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}
