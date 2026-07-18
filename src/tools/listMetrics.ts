import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { VelaEngine } from "../engine.js";

/**
 * Registers `list_metrics`: the agent's map of what THIS caller can ask for.
 * Reflects the caller's role — masked columns and applied row filters are
 * surfaced so the model sets accurate expectations with the user.
 */
export function registerListMetricsTool(server: McpServer, engine: VelaEngine, role: string): void {
  server.registerTool(
    "list_metrics",
    {
      title: "List available metrics",
      description:
        "List the data models, measures, and dimensions the current user is " +
        "allowed to explore. Call this before `explore`. Fields marked masked " +
        "return hashed values; models with a row filter only expose permitted rows.",
    },
    async () => {
      const catalog = engine.listMetrics(role);
      return {
        content: [{ type: "text", text: JSON.stringify(catalog, null, 2) }],
        structuredContent: catalog as unknown as Record<string, unknown>,
      };
    },
  );
}
