#!/usr/bin/env -S npx tsx
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { createMcpServer, initRuntime, type Runtime } from "./runtime.js";

/**
 * Vela over Streamable HTTP — for remote / browser hosts (claude.ai custom
 * connectors, ChatGPT, hosted deployments) that connect to a URL rather than
 * spawning a local process. Stateful: each MCP session gets its own transport
 * over the shared governed engine.
 *
 *   VELA_HTTP_PORT   port to listen on (default: 3000)
 *   VELA_CORS_ORIGIN allowed CORS origin (default: *)
 *
 * NOTE: this endpoint has no built-in auth. For anything beyond local testing,
 * put it behind an authenticating proxy / gateway and derive the role from the
 * authenticated identity.
 */
const PORT = Number(process.env.VELA_HTTP_PORT ?? 3000);
const CORS_ORIGIN = process.env.VELA_CORS_ORIGIN ?? "*";

function setCors(res: ServerResponse): void {
  res.setHeader("Access-Control-Allow-Origin", CORS_ORIGIN);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Mcp-Session-Id, Mcp-Protocol-Version");
  res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c as Buffer));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve(undefined);
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function main(): void {
  const rt: Runtime = initRuntime();
  const transports = new Map<string, StreamableHTTPServerTransport>();

  const httpServer = createServer(async (req, res) => {
    setCors(res);
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }

    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    if (url.pathname === "/" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "text/plain" }).end("vela-mcp ok\n");
      return;
    }
    if (url.pathname !== "/mcp") {
      res.writeHead(404).end();
      return;
    }

    try {
      const sessionId = req.headers["mcp-session-id"] as string | undefined;
      const body = req.method === "POST" ? await readBody(req) : undefined;

      let transport = sessionId ? transports.get(sessionId) : undefined;

      if (!transport) {
        if (req.method === "POST" && isInitializeRequest(body)) {
          // New session: create a transport + a fresh MCP server over the shared engine.
          transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: () => randomUUID(),
            onsessioninitialized: (id) => {
              transports.set(id, transport!);
            },
          });
          transport.onclose = () => {
            if (transport!.sessionId) transports.delete(transport!.sessionId);
          };
          await createMcpServer(rt).connect(transport);
        } else {
          res.writeHead(400, { "Content-Type": "application/json" }).end(
            JSON.stringify({
              jsonrpc: "2.0",
              error: { code: -32000, message: "No valid session. Send an initialize request first." },
              id: null,
            }),
          );
          return;
        }
      }

      await transport.handleRequest(req, res, body);
    } catch (err) {
      if (!res.headersSent) res.writeHead(500).end(String((err as Error).message));
    }
  });

  httpServer.listen(PORT, () => {
    process.stderr.write(`[vela] http server ready on :${PORT}/mcp (role=${rt.role})\n`);
  });

  const shutdown = async () => {
    for (const t of transports.values()) await t.close().catch(() => {});
    await rt.engine.close();
    httpServer.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main();
