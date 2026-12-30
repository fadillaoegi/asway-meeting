import { Pool, type PoolClient } from "pg";
import type { Logger } from "../../application/ports";

export function openDatabase(url: string, logger: Logger): Pool {
  const pool = new Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 5_000 });
  // Tanpa ini, koneksi menganggur yang putus (Postgres dijalankan ulang) mematikan server.
  pool.on("error", (error) => logger.error("Koneksi Postgres terputus", error));
  return pool;
}

export interface Migration {
  name: string;
  run(client: PoolClient): Promise<unknown>;
}

/** Menjalankan yang belum pernah dijalankan, sekali saja walau beberapa server menyala bersamaan. */
export async function migrate(pool: Pool, migrations: Migration[]): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock(727401)");
    await client.query(
      "create table if not exists migrations (name text primary key, applied_at timestamptz not null default now())",
    );
    const { rows } = await client.query<{ name: string }>("select name from migrations");
    const applied = new Set(rows.map(({ name }) => name));
    for (const { name, run } of migrations.filter((migration) => !applied.has(migration.name))) {
      await run(client);
      await client.query("insert into migrations (name) values ($1)", [name]);
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
