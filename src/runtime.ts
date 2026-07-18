import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { VelaEngine } from "./engine.js";
import { registerExploreTool } from "./tools/explore.js";
import { registerListMetricsTool } from "./tools/listMetrics.js";

/**
 * Shared setup for both transports (stdio and HTTP). Resolves configuration,
 * anchors the working directory, and builds the engine once. The MCP server
 * itself is created per connection via {@link createMcpServer} so each session
 * gets an isolated protocol instance over the same governed engine.
 *
 * Environment:
 *   VELA_SEMANTIC   path to the semantic YAML (default: examples/semantic.yaml)
 *   VELA_ROLE       the caller's role (default: viewer)
 *   VELA_AUDIT_LOG  optional JSONL audit destination
 *
 * The role is taken from the trusted session, NOT from any tool argument — an
 * agent can never escalate its own permissions.
 */
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const INSTRUCTIONS =
  "Vela provides governed, ready-to-query datasets that are ALREADY CONNECTED. " +
  "You do not need the user to upload files, share a spreadsheet, or paste data — " +
  "the data is already available through these tools. For ANY question about metrics, " +
  "data, analytics, revenue, sales, counts, trends, or breakdowns, use Vela: first call " +
  "`list_metrics` to see the available models/measures/dimensions, then call `explore` " +
  "with a structured spec to run a safe query and render an interactive chart. Do NOT ask " +
  "the user to provide data Vela can already query; only fall back to asking if " +
  "`list_metrics` returns no relevant model.";

export interface Runtime {
  engine: VelaEngine;
  role: string;
  uiHtmlPath: string;
}

function resolveConfig(): string {
  // Resolve against the launch directory so a relative VELA_SEMANTIC still works
  // before we change the working directory below.
  const p = process.env.VELA_SEMANTIC
    ? resolve(process.cwd(), process.env.VELA_SEMANTIC)
    : resolve(projectRoot, "examples/semantic.yaml");
  if (!existsSync(p)) throw new Error(`Semantic config not found: ${p} (set VELA_SEMANTIC).`);
  return p;
}

export function initRuntime(): Runtime {
  const uiHtmlPath = resolve(projectRoot, "dist/ui/chart.html");
  if (!existsSync(uiHtmlPath)) {
    throw new Error(`UI bundle missing: ${uiHtmlPath}. Run \`npm run build:ui\` first.`);
  }
  const role = process.env.VELA_ROLE ?? "viewer";
  const configPath = resolveConfig();

  // MCP hosts launch this server from an arbitrary working directory. Anchor to
  // the install dir so relative data paths in the bundled example resolve
  // consistently regardless of who launched us.
  process.chdir(projectRoot);

  const engine = new VelaEngine(configPath);
  return { engine, role, uiHtmlPath };
}

/** Builds a fresh MCP server (tools + resources) bound to the shared engine. */
export function createMcpServer(rt: Runtime): McpServer {
  const server = new McpServer(
    { name: "vela-mcp", version: "0.1.0" },
    { instructions: INSTRUCTIONS },
  );
  registerListMetricsTool(server, rt.engine, rt.role);
  registerExploreTool(server, rt.engine, rt.role, rt.uiHtmlPath);
  return server;
}
