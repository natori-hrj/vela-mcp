#!/usr/bin/env -S npx tsx
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { VelaEngine } from "./engine.js";
import { registerExploreTool } from "./tools/explore.js";
import { registerListMetricsTool } from "./tools/listMetrics.js";

/**
 * Vela MCP server (stdio). Configuration comes from the environment:
 *   VELA_SEMANTIC   path to the semantic YAML (default: examples/semantic.yaml)
 *   VELA_ROLE       the caller's role (default: viewer)
 *   VELA_AUDIT_LOG  optional JSONL audit destination
 *
 * The role is taken from the trusted session, NOT from any tool argument — an
 * agent can never escalate its own permissions.
 */
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function resolveConfig(): string {
  // Resolve against the launch directory so a relative VELA_SEMANTIC still works
  // before we change the working directory below.
  const p = process.env.VELA_SEMANTIC
    ? resolve(process.cwd(), process.env.VELA_SEMANTIC)
    : resolve(projectRoot, "examples/semantic.yaml");
  if (!existsSync(p)) throw new Error(`Semantic config not found: ${p} (set VELA_SEMANTIC).`);
  return p;
}

async function main(): Promise<void> {
  const uiHtmlPath = resolve(projectRoot, "dist/ui/chart.html");
  if (!existsSync(uiHtmlPath)) {
    throw new Error(`UI bundle missing: ${uiHtmlPath}. Run \`npm run build:ui\` first.`);
  }

  const role = process.env.VELA_ROLE ?? "viewer";
  const configPath = resolveConfig();

  // MCP hosts launch this server from an arbitrary working directory. Anchor to
  // the install dir so relative data paths in the bundled example (and relative
  // paths in a model's `sql`) resolve consistently regardless of who launched us.
  process.chdir(projectRoot);

  const engine = new VelaEngine(configPath);

  const server = new McpServer(
    { name: "vela-mcp", version: "0.1.0" },
    {
      instructions:
        "Vela provides governed, ready-to-query datasets that are ALREADY CONNECTED. " +
        "You do not need the user to upload files, share a spreadsheet, or paste data — " +
        "the data is already available through these tools. For ANY question about metrics, " +
        "data, analytics, revenue, sales, counts, trends, or breakdowns, use Vela: first call " +
        "`list_metrics` to see the available models/measures/dimensions, then call `explore` " +
        "with a structured spec to run a safe query and render an interactive chart. Do NOT ask " +
        "the user to provide data Vela can already query; only fall back to asking if " +
        "`list_metrics` returns no relevant model.",
    },
  );
  registerListMetricsTool(server, engine, role);
  registerExploreTool(server, engine, role, uiHtmlPath);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(`[vela] server ready (role=${role})\n`);

  const shutdown = async () => {
    await engine.close();
    await server.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  process.stderr.write(`[vela] fatal: ${(err as Error).message}\n`);
  process.exit(1);
});
