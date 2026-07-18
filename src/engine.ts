import { AdapterRegistry, type Row } from "./adapters/index.js";
import { audit } from "./audit/log.js";
import { selectChart, type ChartSpec } from "./chart/select.js";
import { compileQuery, type CompiledColumn } from "./semantic/compile.js";
import { loadSemanticConfig, SemanticIndex } from "./semantic/loader.js";
import { querySpecSchema, type QuerySpec } from "./semantic/schema.js";

export interface ExploreResult {
  chart: ChartSpec;
  columns: CompiledColumn[];
  rows: Row[];
  /** The exact SQL that ran — surfaced for transparency, never model-authored. */
  sql: string;
  rowCount: number;
}

export interface MetricsCatalog {
  models: {
    name: string;
    dimensions: { name: string; type: string; masked: boolean }[];
    measures: { name: string; type: string }[];
    rowFilterApplied: boolean;
  }[];
}

/**
 * The governed exploration core. Everything safety-relevant lives here and is
 * independent of MCP, so it can be exercised directly in tests.
 */
export class VelaEngine {
  private readonly index: SemanticIndex;
  private readonly registry: AdapterRegistry;

  constructor(configPath: string) {
    const config = loadSemanticConfig(configPath);
    this.index = new SemanticIndex(config);
    this.registry = new AdapterRegistry(config.sources);
  }

  /** What THIS caller (by role) is allowed to ask for. Masked dims are flagged. */
  listMetrics(role: string): MetricsCatalog {
    return {
      models: this.index.listModels().map((m) => {
        const maskByCol = new Map(m.access.pii_mask.map((p) => [p.column, p]));
        return {
          name: m.name,
          dimensions: m.dimensions.map((d) => {
            const mask = maskByCol.get(d.column);
            return { name: d.name, type: d.type, masked: !!mask && !mask.unmask.includes(role) };
          }),
          measures: m.measures.map((mm) => ({ name: mm.name, type: mm.type })),
          rowFilterApplied: m.access.row_filters.some((rf) => rf.role === role),
        };
      }),
    };
  }

  async explore(rawSpec: unknown, role: string): Promise<ExploreResult> {
    const parsed = querySpecSchema.safeParse(rawSpec);
    if (!parsed.success) {
      throw new Error(`Invalid query spec:\n${parsed.error.message}`);
    }
    const spec: QuerySpec = parsed.data;
    const started = Date.now();
    const model = this.index.model(spec.model);

    try {
      const compiled = compileQuery(model, spec, role);
      const { assertReadOnlySelect } = await import("./guards/limits.js");
      assertReadOnlySelect(compiled.sql);

      const adapter = this.registry.get(model.source);
      const rawRows = await adapter.run(compiled.sql, compiled.params);
      const rows = coerceMeasures(rawRows, compiled.columns);

      const chart = selectChart(compiled.columns, rows, titleFor(spec));
      audit({ role, model: spec.model, spec, rowCount: rows.length, durationMs: Date.now() - started });

      return { chart, columns: compiled.columns, rows, sql: compiled.sql, rowCount: rows.length };
    } catch (err) {
      audit({
        role,
        model: spec.model,
        spec,
        durationMs: Date.now() - started,
        error: (err as Error).message,
      });
      throw err;
    }
  }

  async close(): Promise<void> {
    await this.registry.closeAll();
  }
}

/** Measures come back as strings from some drivers (Postgres numeric); normalize. */
function coerceMeasures(rows: Row[], columns: CompiledColumn[]): Row[] {
  const measureNames = columns.filter((c) => c.role === "measure").map((c) => c.name);
  if (measureNames.length === 0) return rows;
  return rows.map((row) => {
    const out: Row = { ...row };
    for (const name of measureNames) {
      const n = Number(out[name]);
      out[name] = Number.isFinite(n) ? n : null;
    }
    return out;
  });
}

function titleFor(spec: QuerySpec): string {
  const by = spec.dimensions.length ? ` by ${spec.dimensions.join(", ")}` : "";
  return `${spec.measures.join(", ")}${by}`;
}
