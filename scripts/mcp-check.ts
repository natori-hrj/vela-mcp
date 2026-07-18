import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

/**
 * Boots the real Vela server as a subprocess and drives it as an MCP client:
 * lists tools, calls list_metrics and explore, and reads the chart UI resource.
 * Confirms the server speaks MCP correctly end to end.
 */
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

let failures = 0;
function check(name: string, cond: boolean, detail = ""): void {
  console.log(`${cond ? "✅" : "❌"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!cond) failures++;
}

const transport = new StdioClientTransport({
  command: "npx",
  args: ["tsx", resolve(projectRoot, "src/server.ts")],
  env: { ...process.env, VELA_ROLE: "admin" } as Record<string, string>,
  cwd: projectRoot,
});

const client = new Client({ name: "vela-check", version: "0.1.0" });
await client.connect(transport);

try {
  const tools = await client.listTools();
  const names = tools.tools.map((t) => t.name).sort();
  check("tools/list returns explore + list_metrics", names.join(",") === "explore,list_metrics", names.join(","));

  const exploreTool = tools.tools.find((t) => t.name === "explore");
  check("explore advertises a UI resource", JSON.stringify(exploreTool?._meta ?? {}).includes("ui://vela/chart.html"));

  const metrics = await client.callTool({ name: "list_metrics", arguments: {} });
  check("list_metrics responds", Array.isArray((metrics as any).content) && (metrics as any).content.length > 0);

  const explore = await client.callTool({
    name: "explore",
    arguments: { model: "orders", measures: ["revenue"], dimensions: ["region"] },
  });
  const chart = (explore as any).structuredContent?.chart;
  check("explore returns a bar chart payload", chart?.type === "bar", chart?.type);
  check("explore chart carries data rows", Array.isArray(chart?.data) && chart.data.length === 4, `${chart?.data?.length} rows`);

  const res = await client.readResource({ uri: "ui://vela/chart.html" });
  const html = (res.contents?.[0] as any)?.text ?? "";
  check("chart UI resource is served as HTML", html.includes("<!DOCTYPE html>") && html.length > 10000, `${(html.length / 1024).toFixed(0)} KB`);
  check("chart UI resource uses MCP Apps mime", (res.contents?.[0] as any)?.mimeType?.includes("mcp-app") === true, (res.contents?.[0] as any)?.mimeType);
} finally {
  await client.close();
}

console.log(failures === 0 ? "\nMCP server checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
