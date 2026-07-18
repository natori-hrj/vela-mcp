import { z } from "zod";

/**
 * Zod schemas for (1) the admin-authored semantic layer and (2) the structured
 * query spec the agent is allowed to submit. Both are validated: the semantic
 * file at load time, the query spec at every tool call. The agent can only ever
 * name metrics/dimensions defined here — it never supplies raw SQL.
 */

export const dimensionTypeSchema = z.enum(["string", "time", "number", "bool"]);
export type DimensionType = z.infer<typeof dimensionTypeSchema>;

export const dimensionSchema = z.object({
  name: z.string(),
  column: z.string(),
  type: dimensionTypeSchema,
});
export type Dimension = z.infer<typeof dimensionSchema>;

export const measureSchema = z.object({
  name: z.string(),
  /** Aggregate SQL expression, e.g. "sum(amount)". Authored by the admin only. */
  sql: z.string(),
  type: z.literal("number").default("number"),
});
export type Measure = z.infer<typeof measureSchema>;

export const accessSchema = z
  .object({
    pii_mask: z
      .array(
        z.object({
          column: z.string(),
          /** Roles allowed to see this column unmasked. */
          unmask: z.array(z.string()).default([]),
        }),
      )
      .default([]),
    row_filters: z
      .array(
        z.object({
          role: z.string(),
          /** Trusted, admin-authored SQL predicate injected into WHERE. */
          where: z.string(),
        }),
      )
      .default([]),
  })
  .default({ pii_mask: [], row_filters: [] });
export type Access = z.infer<typeof accessSchema>;

export const modelSchema = z
  .object({
    name: z.string(),
    source: z.string(),
    table: z.string().optional(),
    sql: z.string().optional(),
    dimensions: z.array(dimensionSchema).default([]),
    measures: z.array(measureSchema).min(1),
    access: accessSchema,
  })
  .refine((m) => m.table || m.sql, {
    message: "model must define either `table` or `sql`",
  });
export type Model = z.infer<typeof modelSchema>;

export const sourceSchema = z.object({
  name: z.string(),
  adapter: z.enum(["duckdb", "postgres"]),
  /** duckdb: optional file path (defaults to in-memory). */
  database: z.string().optional(),
  /** postgres: name of the env var holding the DSN. Secrets never live in this file. */
  dsnEnv: z.string().optional(),
});
export type Source = z.infer<typeof sourceSchema>;

export const semanticConfigSchema = z.object({
  sources: z.array(sourceSchema).min(1),
  models: z.array(modelSchema).min(1),
});
export type SemanticConfig = z.infer<typeof semanticConfigSchema>;

// ---------------------------------------------------------------------------
// Query spec — the ONLY thing the agent submits. No raw SQL crosses this line.
// ---------------------------------------------------------------------------

export const filterOpSchema = z.enum([
  "eq",
  "neq",
  "in",
  "gt",
  "gte",
  "lt",
  "lte",
  "last", // relative time window, e.g. { dimension: "ordered", op: "last", value: "30d" }
]);
export type FilterOp = z.infer<typeof filterOpSchema>;

export const filterSchema = z.object({
  dimension: z.string(),
  op: filterOpSchema,
  value: z.union([z.string(), z.number(), z.boolean(), z.array(z.union([z.string(), z.number()]))]),
});
export type Filter = z.infer<typeof filterSchema>;

export const timeGrainSchema = z.enum(["day", "week", "month", "quarter", "year"]);
export type TimeGrain = z.infer<typeof timeGrainSchema>;

export const querySpecSchema = z.object({
  model: z.string(),
  measures: z.array(z.string()).min(1),
  dimensions: z.array(z.string()).default([]),
  filters: z.array(filterSchema).default([]),
  timeGrain: timeGrainSchema.optional(),
  orderBy: z
    .object({ field: z.string(), dir: z.enum(["asc", "desc"]).default("desc") })
    .optional(),
  limit: z.number().int().positive().max(10_000).optional(),
});
export type QuerySpec = z.infer<typeof querySpecSchema>;
