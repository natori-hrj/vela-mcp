#!/usr/bin/env -S npx tsx
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMcpServer, initRuntime } from "./runtime.js";

/**
 * Vela over stdio — for local hosts that launch the server as a subprocess
 * (Claude Desktop, VS Code, Goose, Codex, Cursor). See `http.ts` for the
 * Streamable HTTP entrypoint used by remote / browser hosts.
 */
async function main(): Promise<void> {
  const rt = initRuntime();
  const server = createMcpServer(rt);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(`[vela] stdio server ready (role=${rt.role})\n`);

  const shutdown = async () => {
    await rt.engine.close();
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
