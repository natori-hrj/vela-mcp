import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { VelaEngine } from "../src/engine.js";

/**
 * End-to-end exercise of the governed engine against the sample CSV — no MCP
 * host required. Verifies chart selection, the semantic boundary, row-level
 * security, and PII masking. Exits non-zero on any failed assertion.
 */
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const engine = new VelaEngine(resolve(projectRoot, "examples/semantic.yaml"));

let failures = 0;
function check(name: string, cond: boolean, detail = ""): void {
  const mark = cond ? "✅" : "❌";
  console.log(`${mark} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!cond) failures++;
}

try {
  // 1. revenue by region → bar
  const r1 = await engine.explore(
    { model: "orders", measures: ["revenue"], dimensions: ["region"] },
    "admin",
  );
  check("revenue by region → bar chart", r1.chart.type === "bar", r1.chart.type);
  check("  four regions returned", r1.rowCount === 4, `${r1.rowCount} rows`);

  // 2. revenue over time (month grain) → line
  const r2 = await engine.explore(
    { model: "orders", measures: ["revenue"], dimensions: ["ordered"], timeGrain: "month" },
    "admin",
  );
  check("revenue by month → line chart", r2.chart.type === "line", r2.chart.type);
  check("  two months returned", r2.rowCount === 2, `${r2.rowCount} rows`);

  // 3. single measure, no dimension → KPI
  const r3 = await engine.explore({ model: "orders", measures: ["revenue"] }, "admin");
  check("total revenue → KPI", r3.chart.type === "kpi", r3.chart.type);
  const total = Number(r3.rows[0].revenue);
  check("  total revenue computed", total > 0, `$${total.toLocaleString()}`);

  // 4. two measures + label → scatter
  const r4 = await engine.explore(
    { model: "orders", measures: ["revenue", "avg_order_value"], dimensions: ["region"] },
    "admin",
  );
  check("two measures by region → scatter", r4.chart.type === "scatter", r4.chart.type);

  // 5. ROW-LEVEL SECURITY: sales_west sees only WEST
  const r5 = await engine.explore(
    { model: "orders", measures: ["revenue"], dimensions: ["region"] },
    "sales_west",
  );
  const regions = r5.rows.map((row) => row.region);
  check("row filter: sales_west sees only WEST", regions.length === 1 && regions[0] === "WEST", JSON.stringify(regions));

  // 6. PII MASKING: viewer gets hashed customer, admin gets raw
  const masked = await engine.explore(
    { model: "orders", measures: ["order_count"], dimensions: ["customer"] },
    "viewer",
  );
  const sampleCustomer = String(masked.rows[0].customer);
  check("PII mask: viewer sees hashed customer", /^[0-9a-f]{32}$/.test(sampleCustomer), sampleCustomer);

  const unmasked = await engine.explore(
    { model: "orders", measures: ["order_count"], dimensions: ["customer"] },
    "admin",
  );
  const rawCustomer = String(unmasked.rows[0].customer);
  check("PII mask: admin sees real email", rawCustomer.includes("@"), rawCustomer);

  // 7. SEMANTIC BOUNDARY: unknown measure is rejected
  let rejected = false;
  try {
    await engine.explore({ model: "orders", measures: ["secret_column"] }, "admin");
  } catch {
    rejected = true;
  }
  check("semantic boundary: unknown measure rejected", rejected);

  // 8. filters: last-30d relative window compiles and runs
  const r8 = await engine.explore(
    {
      model: "orders",
      measures: ["revenue"],
      dimensions: ["region"],
      filters: [{ dimension: "region", op: "in", value: ["WEST", "EAST"] }],
    },
    "admin",
  );
  check("in-filter narrows to two regions", r8.rowCount === 2, `${r8.rowCount} rows`);

  // 9. list_metrics reflects role
  const viewerCatalog = engine.listMetrics("viewer");
  const custDim = viewerCatalog.models[0].dimensions.find((d) => d.name === "customer");
  check("catalog: customer flagged masked for viewer", custDim?.masked === true);
} finally {
  await engine.close();
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
