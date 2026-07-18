import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import type { Source } from "../semantic/schema.js";
import type { Adapter, Row } from "./types.js";

/**
 * DuckDB adapter. Backs local files (CSV/Parquet) and an in-memory analytics
 * engine. File-backed databases are opened READ_ONLY. Uses `?` positional
 * parameters, which DuckDB binds natively.
 */
export class DuckDBAdapter implements Adapter {
  readonly kind = "duckdb" as const;
  private instance?: DuckDBInstance;
  private connection?: DuckDBConnection;

  constructor(private readonly source: Source) {}

  private async conn(): Promise<DuckDBConnection> {
    if (this.connection) return this.connection;
    const path = this.source.database ?? ":memory:";
    const options =
      path !== ":memory:" ? { access_mode: "READ_ONLY" } : undefined;
    this.instance = await DuckDBInstance.create(path, options);
    this.connection = await this.instance.connect();
    return this.connection;
  }

  async run(sql: string, params: (string | number | boolean)[]): Promise<Row[]> {
    const conn = await this.conn();
    const reader = await conn.runAndReadAll(sql, params);
    return reader.getRowObjectsJson() as Row[];
  }

  async close(): Promise<void> {
    this.instance?.closeSync();
    this.instance = undefined;
    this.connection = undefined;
  }
}
