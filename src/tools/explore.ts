import { readFileSync } from "node:fs";
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { VelaEngine } from "../engine.js";
import { querySpecSchema } from "../semantic/schema.js";

const UI_URI = "ui://vela/chart.html";

/**
 * Registers the `explore` app-tool and the chart UI resource it renders into.
 * The tool submits a structured spec (never raw SQL); the engine enforces
 * permissions and safety; the result is returned as both a compact summary for
 * the model and a `chart` payload the iframe UI renders interactively.
 */
export function registerExploreTool(
  server: McpServer,
  engine: VelaEngine,
  role: string,
  uiHtmlPath: string,
): void {
  registerAppResource(server, "Vela Chart", UI_URI, {}, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: RESOURCE_MIME_TYPE, text: readFileSync(uiHtmlPath, "utf8") }],
  }));

  registerAppTool(
    server,
    "explore",
    {
      title: "Explore data",
      description:
        "Answer a question about data/metrics/analytics (revenue, sales, counts, trends, " +
        "breakdowns) by querying a governed dataset Vela already has and returning an " +
        "interactive chart. Use this instead of asking the user for data files — the data is " +
        "already connected. Submit a structured spec (metrics, dimensions, filters); only " +
        "metrics and dimensions defined in the semantic layer may be used — never raw SQL. " +
        "Call `list_metrics` first to see what is available.",
      inputSchema: querySpecSchema.shape,
      _meta: { ui: { resourceUri: UI_URI } },
    },
    async (args) => {
      try {
        const result = await engine.explore(args, role);
        const preview = result.rows.slice(0, 50);
        const summary =
          `Rendered a ${result.chart.type} chart: ${result.chart.title} ` +
          `(${result.rowCount} row${result.rowCount === 1 ? "" : "s"}, role=${role}).\n` +
          `Data:\n${JSON.stringify(preview)}`;
        return {
          content: [{ type: "text", text: summary }],
          structuredContent: {
            chart: result.chart,
            sql: result.sql,
            rowCount: result.rowCount,
          },
          // Fallback channel for the UI (invisible to the model): some hosts
          // forward only part of the result to the iframe. The UI reads this if
          // structuredContent is missing.
          _meta: { "vela/chart": result.chart },
        };
      } catch (err) {
        return {
          content: [{ type: "text", text: `Query rejected: ${(err as Error).message}` }],
          isError: true,
        };
      }
    },
  );
}
