import type { DimensionType, Filter, Model, QuerySpec, TimeGrain } from "./schema.js";

/**
 * Compiles a validated {@link QuerySpec} against a {@link Model} into a single
 * parameterized SELECT. Every identifier comes from the admin-authored semantic
 * layer; every value the agent supplied is bound as a parameter. Nothing the
 * model wrote reaches the SQL string verbatim.
 */

export interface CompiledColumn {
  name: string;
  role: "dimension" | "measure";
  type: DimensionType | "number";
  masked?: boolean;
}

export interface CompiledQuery {
  sql: string;
  /** Bound with `?` placeholders (postgres adapter rewrites to `$n`). */
  params: (string | number | boolean)[];
  columns: CompiledColumn[];
  timeDimension?: string;
}

const DEFAULT_LIMIT = 1000;
const HARD_LIMIT = 10_000;

const q = (id: string) => `"${id.replace(/"/g, '""')}"`;

function grainExpr(col: string, grain: TimeGrain): string {
  // date_trunc is supported identically by DuckDB and Postgres.
  return `date_trunc('${grain}', ${col})`;
}

/** Parse a relative window like "30d" / "6m" / "1y" into a safe INTERVAL literal. */
function intervalLiteral(value: string): string {
  const match = /^(\d+)\s*([dwmy])$/i.exec(value.trim());
  if (!match) {
    throw new Error(`Invalid relative window "${value}". Use e.g. "30d", "6m", "1y".`);
  }
  const n = Number(match[1]); // validated integer — safe to inline
  const unit = { d: "day", w: "week", m: "month", y: "year" }[match[2].toLowerCase()]!;
  return `INTERVAL '${n} ${unit}'`;
}

export function compileQuery(
  model: Model,
  spec: QuerySpec,
  role: string,
): CompiledQuery {
  const dimByName = new Map(model.dimensions.map((d) => [d.name, d]));
  const measureByName = new Map(model.measures.map((m) => [m.name, m]));
  const maskByColumn = new Map(model.access.pii_mask.map((p) => [p.column, p]));

  const params: (string | number | boolean)[] = [];
  const columns: CompiledColumn[] = [];
  const selectParts: string[] = [];
  const groupByParts: string[] = [];
  let timeDimension: string | undefined;

  // ---- dimensions ----
  for (const name of spec.dimensions) {
    const dim = dimByName.get(name);
    if (!dim) {
      throw new Error(
        `Unknown dimension "${name}" on model "${model.name}". Allowed: ${[...dimByName.keys()].join(", ") || "(none)"}`,
      );
    }
    let expr = `base.${q(dim.column)}`;

    // PII masking: hash unless the caller's role is explicitly allowed.
    const mask = maskByColumn.get(dim.column);
    let masked = false;
    if (mask && !mask.unmask.includes(role)) {
      expr = `md5(CAST(${expr} AS VARCHAR))`;
      masked = true;
    }

    if (dim.type === "time" && spec.timeGrain) {
      expr = grainExpr(`base.${q(dim.column)}`, spec.timeGrain);
    }
    if (dim.type === "time") timeDimension = name;

    selectParts.push(`${expr} AS ${q(name)}`);
    groupByParts.push(expr);
    columns.push({ name, role: "dimension", type: dim.type, masked });
  }

  // ---- measures ----
  for (const name of spec.measures) {
    const measure = measureByName.get(name);
    if (!measure) {
      throw new Error(
        `Unknown measure "${name}" on model "${model.name}". Allowed: ${[...measureByName.keys()].join(", ")}`,
      );
    }
    selectParts.push(`${measure.sql} AS ${q(name)}`);
    columns.push({ name, role: "measure", type: "number" });
  }

  // ---- from ----
  const from = model.table
    ? `${model.table} AS base`
    : `(${model.sql}) AS base`;

  // ---- where: trusted row-level security + parameterized user filters ----
  const whereParts: string[] = [];
  for (const rf of model.access.row_filters) {
    if (rf.role === role) whereParts.push(`(${rf.where})`); // admin-authored, trusted
  }
  for (const filter of spec.filters) {
    whereParts.push(compileFilter(model, filter, params));
  }

  // ---- assemble ----
  let sql = `SELECT ${selectParts.join(", ")}\nFROM ${from}`;
  if (whereParts.length) sql += `\nWHERE ${whereParts.join(" AND ")}`;
  if (groupByParts.length) sql += `\nGROUP BY ${groupByParts.join(", ")}`;
  sql += `\n${orderByClause(spec, columns, timeDimension)}`;

  const limit = Math.min(spec.limit ?? DEFAULT_LIMIT, HARD_LIMIT);
  sql += `\nLIMIT ${limit}`;

  return { sql, params, columns, timeDimension };
}

function compileFilter(model: Model, filter: Filter, params: (string | number | boolean)[]): string {
  const dim = model.dimensions.find((d) => d.name === filter.dimension);
  if (!dim) {
    throw new Error(`Filter references unknown dimension "${filter.dimension}".`);
  }
  const col = `base.${q(dim.column)}`;

  switch (filter.op) {
    case "eq":
    case "neq":
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      if (Array.isArray(filter.value)) {
        throw new Error(`Filter op "${filter.op}" expects a scalar value.`);
      }
      const sqlOp = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" }[filter.op];
      params.push(filter.value);
      return `${col} ${sqlOp} ?`;
    }
    case "in": {
      const values = Array.isArray(filter.value) ? filter.value : [filter.value];
      if (values.length === 0) return "1 = 0";
      const placeholders = values.map((v) => {
        params.push(v);
        return "?";
      });
      return `${col} IN (${placeholders.join(", ")})`;
    }
    case "last": {
      if (typeof filter.value !== "string") {
        throw new Error(`Filter op "last" expects a string like "30d".`);
      }
      return `${col} >= (CURRENT_DATE - ${intervalLiteral(filter.value)})`;
    }
  }
}

function orderByClause(
  spec: QuerySpec,
  columns: CompiledColumn[],
  timeDimension: string | undefined,
): string {
  const names = new Set(columns.map((c) => c.name));
  if (spec.orderBy && names.has(spec.orderBy.field)) {
    return `ORDER BY ${q(spec.orderBy.field)} ${spec.orderBy.dir === "asc" ? "ASC" : "DESC"}`;
  }
  // Sensible defaults: time series ascending; otherwise largest measure first.
  if (timeDimension) return `ORDER BY ${q(timeDimension)} ASC`;
  const firstMeasure = columns.find((c) => c.role === "measure");
  return firstMeasure ? `ORDER BY ${q(firstMeasure.name)} DESC` : "";
}
