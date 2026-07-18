import { renderInto, type ChartSpec } from "./render.js";

/**
 * Standalone preview entry — renders sample charts with no MCP host, so you can
 * open dist/ui/preview.html in a browser and see exactly what Vela returns in
 * chat. Cycles through the chart types the auto-selector produces.
 */
const SAMPLES: ChartSpec[] = [
  {
    type: "bar",
    title: "revenue by region",
    x: "region",
    y: ["revenue"],
    columns: [
      { name: "region", role: "dimension", type: "string" },
      { name: "revenue", role: "measure", type: "number" },
    ],
    data: [
      { region: "WEST", revenue: 4462.98 },
      { region: "SOUTH", revenue: 4459.5 },
      { region: "EAST", revenue: 3701.73 },
      { region: "NORTH", revenue: 3492.5 },
    ],
  },
  {
    type: "line",
    title: "revenue by month",
    x: "ordered",
    y: ["revenue"],
    series: "category",
    columns: [
      { name: "ordered", role: "dimension", type: "time" },
      { name: "category", role: "dimension", type: "string" },
      { name: "revenue", role: "measure", type: "number" },
    ],
    data: [
      { ordered: "2026-05", category: "Electronics", revenue: 4380 },
      { ordered: "2026-06", category: "Electronics", revenue: 6350 },
      { ordered: "2026-05", category: "Home", revenue: 848 },
      { ordered: "2026-06", category: "Home", revenue: 762 },
      { ordered: "2026-05", category: "Toys", revenue: 178 },
      { ordered: "2026-06", category: "Toys", revenue: 210 },
    ],
  },
  {
    type: "kpi",
    title: "total revenue",
    y: ["revenue"],
    columns: [{ name: "revenue", role: "measure", type: "number" }],
    data: [{ revenue: 14113.46 }],
  },
];

const app = document.getElementById("root")!;
app.innerHTML = ""; // clear the initial "Loading…" placeholder
for (const spec of SAMPLES) {
  const block = document.createElement("div");
  block.style.marginBottom = "20px";
  app.appendChild(block);
  renderInto(block, spec);
}
