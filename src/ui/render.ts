/**
 * Pure, host-independent chart renderer. Given a container and a ChartSpec it
 * draws an interactive chart with dependency-free SVG (CSP-safe). Kept separate
 * from the MCP App wiring so it can render both inside the host iframe and in a
 * standalone preview page.
 */

export type Row = Record<string, unknown>;
export interface Column { name: string; role: "dimension" | "measure"; type: string; masked?: boolean }
export interface ChartSpec {
  type: "kpi" | "line" | "bar" | "scatter" | "table";
  title: string;
  x?: string;
  y: string[];
  series?: string;
  columns: Column[];
  data: Row[];
}

export interface RenderHandlers {
  /** Called when the user switches chart type via the picker. */
  onSwitch?: (type: ChartSpec["type"]) => void;
}

const PALETTE = ["#4f8cff", "#22c55e", "#f59e0b", "#ef4444", "#a855f7", "#14b8a6", "#e879f9"];

export function renderInto(root: HTMLElement, spec: ChartSpec, handlers: RenderHandlers = {}): void {
  let override: ChartSpec["type"] | null = null;

  const draw = () => {
    const type = override ?? spec.type;
    const container = el("div", "card");
    container.appendChild(header(spec, type, (next) => {
      override = next;
      draw();
      handlers.onSwitch?.(next);
    }));
    const body = el("div", "body");
    try {
      body.appendChild(renderChart(spec, type));
    } catch (err) {
      body.appendChild(el("div", "empty", String((err as Error).message)));
    }
    container.appendChild(body);
    root.innerHTML = "";
    root.appendChild(container);
  };

  draw();
}

export function renderError(root: HTMLElement, message: string): void {
  root.innerHTML = "";
  root.appendChild(el("div", "empty", `⚠️ ${message}`));
}

function header(
  spec: ChartSpec,
  type: ChartSpec["type"],
  onSwitch: (t: ChartSpec["type"]) => void,
): HTMLElement {
  const bar = el("div", "header");
  bar.appendChild(el("h1", "title", spec.title));
  const alt = alternativeTypes(spec);
  if (alt.length > 1) {
    const select = document.createElement("select");
    select.className = "picker";
    for (const t of alt) {
      const opt = document.createElement("option");
      opt.value = t;
      opt.textContent = t;
      if (t === type) opt.selected = true;
      select.appendChild(opt);
    }
    select.addEventListener("change", () => onSwitch(select.value as ChartSpec["type"]));
    bar.appendChild(select);
  }
  return bar;
}

function alternativeTypes(spec: ChartSpec): ChartSpec["type"][] {
  const dims = spec.columns.filter((c) => c.role === "dimension");
  const measures = spec.columns.filter((c) => c.role === "measure");
  const hasTime = dims.some((d) => d.type === "time");
  const set = new Set<ChartSpec["type"]>([spec.type, "table"]);
  if (dims.length >= 1 && measures.length >= 1) set.add("bar");
  if (hasTime) set.add("line");
  if (measures.length >= 2 && dims.length >= 1) set.add("scatter");
  return [...set];
}

function renderChart(spec: ChartSpec, type: ChartSpec["type"]): HTMLElement | SVGElement {
  if (!spec.data.length) return el("div", "empty", "No rows matched.");
  switch (type) {
    case "kpi": return renderKpi(spec);
    case "bar": return renderBar(spec);
    case "line": return renderLine(spec);
    case "scatter": return renderScatter(spec);
    default: return renderTable(spec);
  }
}

function renderKpi(spec: ChartSpec): HTMLElement {
  const measure = spec.y[0];
  const value = Number(spec.data[0]?.[measure] ?? 0);
  const wrap = el("div", "kpi");
  wrap.appendChild(el("div", "kpi-value", formatNumber(value)));
  wrap.appendChild(el("div", "kpi-label", measure));
  return wrap;
}

const W = 640, H = 320, PAD = { l: 56, r: 16, t: 16, b: 44 };
const plotW = W - PAD.l - PAD.r;
const plotH = H - PAD.t - PAD.b;

function svgEl(): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("class", "chart");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  return svg;
}

function ns(tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== undefined) node.textContent = text;
  return node as SVGElement;
}

function axes(svg: SVGSVGElement, maxY: number): void {
  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const y = PAD.t + (plotH * i) / ticks;
    const value = maxY * (1 - i / ticks);
    svg.appendChild(ns("line", { x1: PAD.l, y1: y, x2: W - PAD.r, y2: y, class: "grid" }));
    svg.appendChild(ns("text", { x: PAD.l - 8, y: y + 4, class: "axis", "text-anchor": "end" }, formatNumber(value)));
  }
}

function renderBar(spec: ChartSpec): SVGSVGElement {
  const svg = svgEl();
  const measure = spec.y[0];
  const cat = spec.x!;
  const rows = spec.data;
  const maxY = Math.max(...rows.map((r) => Number(r[measure]) || 0), 0) || 1;
  axes(svg, maxY);
  const bw = plotW / rows.length;
  rows.forEach((r, i) => {
    const v = Number(r[measure]) || 0;
    const h = (v / maxY) * plotH;
    const x = PAD.l + i * bw + bw * 0.15;
    const y = PAD.t + plotH - h;
    const rect = ns("rect", { x, y, width: bw * 0.7, height: h, rx: 3, fill: PALETTE[0], class: "bar" });
    rect.appendChild(ns("title", {}, `${r[cat]}: ${formatNumber(v)}`));
    svg.appendChild(rect);
    svg.appendChild(ns("text", { x: PAD.l + i * bw + bw / 2, y: H - PAD.b + 18, class: "axis", "text-anchor": "middle" }, truncate(String(r[cat]))));
  });
  return svg;
}

function renderLine(spec: ChartSpec): SVGSVGElement {
  const svg = svgEl();
  const xKey = spec.x!;
  const seriesKey = spec.series;
  const measure = spec.y[0];

  const groups = new Map<string, Row[]>();
  if (seriesKey) {
    for (const r of spec.data) {
      const k = String(r[seriesKey]);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(r);
    }
  } else {
    groups.set(measure, spec.data);
  }

  const xs = [...new Set(spec.data.map((r) => String(r[xKey])))].sort();
  const maxY = Math.max(...spec.data.map((r) => Number(r[measure]) || 0), 0) || 1;
  axes(svg, maxY);
  const xAt = (x: string) => PAD.l + (xs.indexOf(x) / Math.max(xs.length - 1, 1)) * plotW;
  const yAt = (v: number) => PAD.t + plotH - (v / maxY) * plotH;

  let ci = 0;
  for (const [label, rows] of groups) {
    const color = PALETTE[ci++ % PALETTE.length];
    const pts = rows
      .slice()
      .sort((a, b) => String(a[xKey]).localeCompare(String(b[xKey])))
      .map((r) => `${xAt(String(r[xKey]))},${yAt(Number(r[measure]) || 0)}`)
      .join(" ");
    svg.appendChild(ns("polyline", { points: pts, fill: "none", stroke: color, "stroke-width": 2.5, class: "line" }));
    if (seriesKey) svg.appendChild(legend(ci - 1, label, color));
  }

  xs.forEach((x, i) => {
    if (xs.length > 8 && i % Math.ceil(xs.length / 8) !== 0) return;
    svg.appendChild(ns("text", { x: xAt(x), y: H - PAD.b + 18, class: "axis", "text-anchor": "middle" }, truncate(x, 10)));
  });
  return svg;
}

function renderScatter(spec: ChartSpec): SVGSVGElement {
  const svg = svgEl();
  const xKey = spec.x!;
  const yKey = spec.y[0];
  const label = spec.series;
  const maxX = Math.max(...spec.data.map((r) => Number(r[xKey]) || 0), 0) || 1;
  const maxY = Math.max(...spec.data.map((r) => Number(r[yKey]) || 0), 0) || 1;
  axes(svg, maxY);
  for (const r of spec.data) {
    const cx = PAD.l + (Number(r[xKey]) / maxX) * plotW;
    const cy = PAD.t + plotH - (Number(r[yKey]) / maxY) * plotH;
    const dot = ns("circle", { cx, cy, r: 6, fill: PALETTE[0], opacity: 0.75, class: "dot" });
    dot.appendChild(ns("title", {}, `${label ? r[label] + " — " : ""}${xKey}: ${formatNumber(Number(r[xKey]))}, ${yKey}: ${formatNumber(Number(r[yKey]))}`));
    svg.appendChild(dot);
  }
  svg.appendChild(ns("text", { x: W / 2, y: H - 6, class: "axis", "text-anchor": "middle" }, xKey));
  return svg;
}

function renderTable(spec: ChartSpec): HTMLElement {
  const table = document.createElement("table");
  table.className = "grid";
  const head = document.createElement("tr");
  for (const c of spec.columns) head.appendChild(el("th", c.role === "measure" ? "num" : "", c.name + (c.masked ? " 🔒" : "")));
  table.appendChild(head);
  for (const r of spec.data.slice(0, 100)) {
    const tr = document.createElement("tr");
    for (const c of spec.columns) {
      const v = r[c.name];
      tr.appendChild(el("td", c.role === "measure" ? "num" : "", c.role === "measure" ? formatNumber(Number(v)) : String(v ?? "")));
    }
    table.appendChild(tr);
  }
  return table;
}

function legend(i: number, label: string, color: string): SVGElement {
  const g = ns("g", { transform: `translate(${W - PAD.r - 120}, ${PAD.t + i * 18})` });
  g.appendChild(ns("rect", { x: 0, y: 0, width: 10, height: 10, rx: 2, fill: color }));
  g.appendChild(ns("text", { x: 16, y: 9, class: "axis" }, truncate(label, 14)));
  return g;
}

function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (Math.abs(n) >= 1000) return n.toLocaleString(undefined, { maximumFractionDigits: 0 });
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function truncate(s: string, max = 8): string {
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}
