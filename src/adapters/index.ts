import type { Source } from "../semantic/schema.js";
import { DuckDBAdapter } from "./duckdb.js";
import { PostgresAdapter } from "./postgres.js";
import type { Adapter } from "./types.js";

export type { Adapter, Row } from "./types.js";

/** Lazily creates and caches one adapter per source, keyed by source name. */
export class AdapterRegistry {
  private readonly cache = new Map<string, Adapter>();

  constructor(private readonly sources: Source[]) {}

  get(sourceName: string): Adapter {
    const cached = this.cache.get(sourceName);
    if (cached) return cached;

    const source = this.sources.find((s) => s.name === sourceName);
    if (!source) throw new Error(`Unknown source "${sourceName}".`);

    const adapter: Adapter =
      source.adapter === "duckdb" ? new DuckDBAdapter(source) : new PostgresAdapter(source);
    this.cache.set(sourceName, adapter);
    return adapter;
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.cache.values()].map((a) => a.close()));
    this.cache.clear();
  }
}
