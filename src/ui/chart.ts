import { App, applyDocumentTheme, getDocumentTheme } from "@modelcontextprotocol/ext-apps";
import { renderInto, renderError, type ChartSpec } from "./render.js";

/**
 * MCP App wiring for the chart view. Runs inside the host's sandboxed iframe:
 * receives the tool result over the postMessage bridge, hands the ChartSpec to
 * the pure renderer, and reports the user's chart choice back into model context.
 *
 * It also shows a visible status while connecting so a blank frame is never
 * ambiguous — if the frame shows nothing the script didn't run; if it shows a
 * status line the bridge is being exercised.
 */
const root = () => document.getElementById("root")!;
let rendered = false;

function status(msg: string): void {
  if (rendered) return;
  root().innerHTML = `<div class="empty">${msg}</div>`;
}

// Proves the inline script executed (vs. a frame the host rendered but never ran).
status("Vela: starting…");

const app = new App({ name: "vela-chart", version: "0.1.0" }, {}, { autoResize: true });

function extractChart(params: any): ChartSpec | undefined {
  // Primary: structuredContent. Fallbacks cover hosts that forward only part of
  // the tool result to the iframe.
  return (
    params?.structuredContent?.chart ??
    params?.result?.structuredContent?.chart ??
    params?._meta?.["vela/chart"] ??
    params?.result?._meta?.["vela/chart"]
  ) as ChartSpec | undefined;
}

app.ontoolresult = (params: any) => {
  const spec = extractChart(params);
  if (!spec) {
    status(`Vela: result received but no chart payload (keys: ${Object.keys(params ?? {}).join(", ") || "none"})`);
    return;
  }
  rendered = true;
  renderInto(root(), spec, {
    onSwitch: (type) => {
      app
        .updateModelContext({
          content: [{ type: "text", text: `The user switched the chart to a ${type} view.` }],
        })
        .catch(() => {});
    },
  });
};

app.onhostcontextchanged = () => applyDocumentTheme(getDocumentTheme());

applyDocumentTheme(getDocumentTheme());
app
  .connect()
  .then(() => status("Vela: connected — waiting for data…"))
  .catch((err) => renderError(root(), `Vela connect failed: ${String(err)}`));
