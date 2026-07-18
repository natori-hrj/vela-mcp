import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Bundles the iframe UI (App bridge + SVG renderer) into a single self-contained
 * HTML file. No external scripts, fonts, or network calls — CSP-safe for the
 * host's sandboxed iframe. Output: dist/ui/chart.html.
 */
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const template = readFileSync(resolve(rootDir, "src/ui/template.html"), "utf8");

async function bundleInto(entry, outName) {
  const result = await build({
    entryPoints: [resolve(rootDir, entry)],
    bundle: true,
    // Classic IIFE (not an ES module): MCP Apps hosts load the UI into a
    // sandboxed `srcdoc` iframe with a null origin, where `<script type="module">`
    // often refuses to execute. A classic script runs reliably there.
    format: "iife",
    platform: "browser",
    target: "es2020",
    minify: true,
    write: false,
  });
  const js = result.outputFiles[0].text;
  const html = template.replace("<!--APP_SCRIPT-->", `<script>\n${js}\n</script>`);
  const outPath = resolve(rootDir, "dist/ui", outName);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, html);
  console.error(`[vela] built ${outName} (${(html.length / 1024).toFixed(1)} KB)`);
}

// The real host UI (App bridge) and a standalone preview you can open directly.
await bundleInto("src/ui/chart.ts", "chart.html");
await bundleInto("src/ui/preview.ts", "preview.html");
