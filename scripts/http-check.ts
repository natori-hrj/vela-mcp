import { spawn } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

/**
 * Boots the Vela HTTP server as a subprocess and drives it over Streamable HTTP:
 * initialize, list tools, call explore, read the chart resource. Confirms the
 * remote/browser transport works end to end.
 */
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 3939;

let failures = 0;
function check(name: string, cond: boolean, detail = ""): void {
  console.log(`${cond ? "✅" : "❌"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!cond) failures++;
}

const child = spawn("npx", ["tsx", resolve(projectRoot, "src/http.ts")], {
  cwd: projectRoot,
  env: { ...process.env, VELA_HTTP_PORT: String(PORT), VELA_ROLE: "admin" },
});

// Wait until the server prints its ready line on stderr.
await new Promise<void>((resolveReady, reject) => {
  const timer = setTimeout(() => reject(new Error("server did not start in time")), 15000);
  child.stderr.on("data", (d: Buffer) => {
    if (d.toString().includes("http server ready")) {
      clearTimeout(timer);
      resolveReady();
    }
  });
  child.on("exit", (code) => reject(new Error(`server exited early (code ${code})`)));
});

const client = new Client({ name: "http-check", version: "0.1.0" });
const transport = new StreamableHTTPClientTransport(new URL(`http://localhost:${PORT}/mcp`));

try {
  await client.connect(transport);

  const tools = await client.listTools();
  const names = tools.tools.map((t) => t.name).sort();
  check("tools/list over HTTP", names.join(",") === "explore,list_metrics", names.join(","));

  const explore: any = await client.callTool({
    name: "explore",
    arguments: { model: "orders", measures: ["revenue"], dimensions: ["region"] },
  });
  const chart = explore.structuredContent?.chart;
  check("explore over HTTP returns a bar chart", chart?.type === "bar", chart?.type);
  check("chart carries 4 rows", Array.isArray(chart?.data) && chart.data.length === 4, `${chart?.data?.length} rows`);

  const resource = await client.readResource({ uri: "ui://vela/chart.html" });
  const html = (resource.contents?.[0] as any)?.text ?? "";
  check("chart UI resource served over HTTP", html.includes("<!DOCTYPE html>") && html.length > 10000);
} finally {
  await client.close().catch(() => {});
  child.kill("SIGTERM");
}

console.log(failures === 0 ? "\nHTTP server checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
