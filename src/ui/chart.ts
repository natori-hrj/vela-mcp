import { App, applyDocumentTheme, getDocumentTheme } from "@modelcontextprotocol/ext-apps";
import { renderInto, renderError, type ChartSpec } from "./render.js";

/**
 * MCP App wiring for the chart view. Runs inside the host's sandboxed iframe:
 * receives the tool result over the postMessage bridge, hands the ChartSpec to
 * the pure renderer, and reports the user's chart choice back into model context
 * so the conversation stays in sync with what they're looking at.
 */
const app = new App({ name: "vela-chart", version: "0.1.0" }, {}, { autoResize: true });
const root = () => document.getElementById("root")!;

app.ontoolresult = (params: any) => {
  const spec: ChartSpec | undefined = params?.structuredContent?.chart;
  if (!spec) return;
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
app.connect().catch((err) => renderError(root(), String(err)));
