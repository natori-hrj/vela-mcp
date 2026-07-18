export type Row = Record<string, unknown>;

/**
 * A data source connector. Adapters translate the compiler's neutral `?`-style
 * parameterized SQL into their own dialect and return plain row objects.
 * Adapters are responsible for enforcing read-only execution.
 */
export interface Adapter {
  readonly kind: "duckdb" | "postgres";
  run(sql: string, params: (string | number | boolean)[]): Promise<Row[]>;
  close(): Promise<void>;
}
