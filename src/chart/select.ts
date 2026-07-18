import type { CompiledColumn } from "../semantic/compile.js";
import type { Row } from "../adapters/types.js";

export type ChartType = "kpi" | "line" | "bar" | "scatter" | "table";

export interface ChartSpec {
  type: ChartType;
  title: string;
  /** Category / x-axis column. */
  x?: string;
  /** One or more measure columns to plot. */
  y: string[];
  /** Categorical column used to split into multiple series (line/bar). */
  series?: string;
  columns: CompiledColumn[];
  data: Row[];
}

/**
 * Picks a chart from the *shape* of the result — dimension count, whether a
 * dimension is temporal, and measure count — mirroring how an analyst would
 * choose. The agent may override, but this is a sensible default every time.
 */
export function selectChart(columns: CompiledColumn[], rows: Row[], title: string): ChartSpec {
  const dims = columns.filter((c) => c.role === "dimension");
  const measures = columns.filter((c) => c.role === "measure");
  const y = measures.map((m) => m.name);
  const timeDim = dims.find((d) => d.type === "time");
  const catDims = dims.filter((d) => d.type !== "time");

  // Single number → KPI card.
  if (dims.length === 0 && measures.length === 1) {
    return { type: "kpi", title, y, columns, data: rows };
  }

  // Anything over time → line. A second categorical dim becomes the series.
  if (timeDim) {
    return {
      type: "line",
      title,
      x: timeDim.name,
      y,
      series: catDims[0]?.name,
      columns,
      data: rows,
    };
  }

  // Two measures with a label → scatter (correlation).
  if (measures.length >= 2 && catDims.length >= 1) {
    return {
      type: "scatter",
      title,
      x: measures[0].name,
      y: [measures[1].name],
      series: catDims[0].name,
      columns,
      data: rows,
    };
  }

  // One categorical axis → bar.
  if (catDims.length === 1) {
    return { type: "bar", title, x: catDims[0].name, y, columns, data: rows };
  }

  // Two categoricals → grouped/stacked bar.
  if (catDims.length >= 2) {
    return {
      type: "bar",
      title,
      x: catDims[0].name,
      y: [measures[0]?.name].filter(Boolean) as string[],
      series: catDims[1].name,
      columns,
      data: rows,
    };
  }

  return { type: "table", title, y, columns, data: rows };
}
