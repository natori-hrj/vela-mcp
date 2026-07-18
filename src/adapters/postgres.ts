import pg from "pg";
import type { Source } from "../semantic/schema.js";
import type { Adapter, Row } from "./types.js";

/**
 * Postgres adapter. Every query runs inside a READ ONLY transaction as
 * defense-in-depth, so even a malformed compiled statement cannot mutate data.
 * The DSN is read from the env var named by `source.dsnEnv`; it never lives in
 * the semantic file.
 */
export class PostgresAdapter implements Adapter {
  readonly kind = "postgres" as const;
  private pool: pg.Pool;

  constructor(source: Source) {
    if (!source.dsnEnv) {
      throw new Error(`Postgres source "${source.name}" must set \`dsnEnv\`.`);
    }
    const dsn = process.env[source.dsnEnv];
    if (!dsn) {
      throw new Error(
        `Env var "${source.dsnEnv}" (DSN for source "${source.name}") is not set.`,
      );
    }
    this.pool = new pg.Pool({ connectionString: dsn, max: 4 });
  }

  async run(sql: string, params: (string | number | boolean)[]): Promise<Row[]> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET TRANSACTION READ ONLY");
      const result = await client.query(toDollarPlaceholders(sql), params);
      await client.query("COMMIT");
      return result.rows as Row[];
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

/** Rewrites neutral `?` placeholders to Postgres `$1, $2, ...`. */
function toDollarPlaceholders(sql: string): string {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}
