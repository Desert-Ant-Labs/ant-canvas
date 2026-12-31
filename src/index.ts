import { parseAppSpec, validateAppSpec } from "./app.js";
import { compileDocumentHtml, parseDocumentFrontmatter } from "./document.js";
import { esc } from "./format.js";
import { parseViz, validateViz } from "./parser.js";
import { getRenderer, listRenderers, registerRenderer } from "./registry.js";
import { renderBarOrColumn } from "./renderers/bar.js";
import { renderCallout } from "./renderers/callout.js";
import { renderDonutOrStack } from "./renderers/donut.js";
import { parseFlowGraph, renderFlow } from "./renderers/flow.js";
import { renderGrid } from "./renderers/grid.js";
import { renderKpi } from "./renderers/kpi.js";
import { renderLineOrArea } from "./renderers/line.js";
import { renderScatter } from "./renderers/scatter.js";
import { renderTable } from "./renderers/table.js";
import { hydrateAll, hydrateCard, renderStreamingSkeleton } from "./runtime.js";
import {
  buildScratchpadHtml,
  normalizeScratchpadSvg,
  patchScratchpadContent,
  SCRATCHPAD_KIT_CSS,
  validateScratchpad,
} from "./scratchpad.js";
import { CHART_PALETTES, contrastRatio, contrastingInk, deriveSeriesFromAccent, resolveTheme, THEME_PRESETS, themeToCssVars } from "./theme.js";
import type { DocumentOptions, RenderOptions, ThemeInput, VizSpec } from "./types.js";

export type * from "./types.js";
export {
  buildScratchpadHtml,
  CHART_PALETTES,
  contrastRatio,
  contrastingInk,
  deriveSeriesFromAccent,
  getRenderer,
  hydrateAll,
  hydrateCard,
  listRenderers,
  parseAppSpec,
  validateAppSpec,
  normalizeScratchpadSvg,
  parseDocumentFrontmatter,
  parseFlowGraph,
  parseViz,
  patchScratchpadContent,
  registerRenderer,
  renderStreamingSkeleton,
  resolveTheme,
  SCRATCHPAD_KIT_CSS,
  THEME_PRESETS,
  themeToCssVars,
  validateScratchpad,
  validateViz,
};

// Register built-in visual primitives through the pluggable registry.
registerRenderer("kpi", renderKpi);
registerRenderer("bar", renderBarOrColumn);
registerRenderer("column", renderBarOrColumn);
registerRenderer("line", renderLineOrArea);
registerRenderer("area", renderLineOrArea);
registerRenderer("scatter", renderScatter);
registerRenderer("donut", renderDonutOrStack);
registerRenderer("stack", renderDonutOrStack);
registerRenderer("table", renderTable);
registerRenderer("callout", renderCallout);
registerRenderer("flow", renderFlow);
registerRenderer("grid", (spec, theme, opts, renderChild) => renderGrid(spec, theme, renderChild || renderSpec, opts));

function renderSpec(spec: VizSpec, opts?: RenderOptions): string {
  const docEl = typeof document !== "undefined" ? document.documentElement : null;
  const docThemeAttr = docEl?.dataset.avTheme || docEl?.dataset.theme || "";
  const preferDark = docThemeAttr === "dark";
  const docPalette = docEl?.dataset.avPalette;
  const hostLayer: ThemeInput | undefined =
    docThemeAttr === "dark" || docThemeAttr === "light" || docPalette
      ? {
          ...(docThemeAttr === "dark" || docThemeAttr === "light" ? { preset: docThemeAttr as "dark" | "light" } : {}),
          ...(docPalette && docPalette in CHART_PALETTES ? { palette: docPalette as keyof typeof CHART_PALETTES } : {}),
        }
      : undefined;
  const cascade: Array<ThemeInput | undefined> = [hostLayer, ...(opts?.themeCascade || []), opts?.theme, spec.theme];
  const theme = resolveTheme(cascade, preferDark);

  const renderer = getRenderer(spec.type) || renderTable;
  return renderer(spec, theme, opts, renderSpec);
}

/**
 * Render a declarative ```canvas / ```viz / ```chart block string into HTML.
 * Never throws on malformed user/model input unless `throwOnError` is true;
 * returns a clean inline diagnostic card instead.
 */
export function renderCanvas(source: string, opts?: RenderOptions & { throwOnError?: boolean }): string {
  const res = validateViz(source);
  if (!res.valid || !res.spec) {
    if (opts?.throwOnError) {
      throw new Error(res.issues[0]?.message || "Invalid visualization block.");
    }
    // Graceful small-model fallback: if the data table itself is valid (for example a text-only
    // table accidentally marked type: bar or a scatter missing Y), render a clean interactive table
    // instead of breaking the chat view.
    const fallbackSrc = source.replace(/^\s*(?:type|chart|kind):\s*[^\n]+/im, "type: table");
    if (fallbackSrc !== source) {
      const fb = validateViz(fallbackSrc);
      if (fb.valid && fb.spec) {
        return renderSpec(fb.spec, opts);
      }
    }
    const msg = res.issues.map((x) => `Line ${x.line}: ${x.message}`).join(" ");
    return `<div class="av-card"><div class="av-error">${esc(msg)}</div></div>`;
  }
  return renderSpec(res.spec, opts);
}

export const renderViz = renderCanvas;

/** Mount a declarative block into a DOM element and immediately hydrate interactions. */
export function mountCanvas(target: HTMLElement | string, source: string, opts?: RenderOptions): HTMLElement | null {
  let el = typeof target === "string" ? document.querySelector<HTMLElement>(target) : target;
  if (!el) return null;
  // Small models occasionally use <canvas id="chart"> from Chart.js habits; HTML inside <canvas> does not display.
  if (el.tagName === "CANVAS" && el.parentNode) {
    const host = document.createElement("div");
    if (el.id) host.id = el.id;
    if (el.className) host.className = el.className;
    host.style.width = "100%";
    el.parentNode.replaceChild(host, el);
    el = host;
  }
  const measuredW =
    opts?.width !== undefined
      ? opts.width
      : el.clientWidth > 120
        ? Math.max(270, Math.min(760, Math.round(el.clientWidth - 36)))
        : undefined;
  const effectiveOpts = measuredW !== undefined ? { ...opts, width: measuredW } : opts;
  el.innerHTML = renderCanvas(source, effectiveOpts);
  hydrateAll(el);
  return el.querySelector<HTMLElement>("[data-av-root]");
}

export const mountViz = mountCanvas;

/** Compile a Markdown report (with frontmatter, ```canvas/```viz/```chart blocks, and themes) into a standalone HTML string. */
export function compileDocument(markdown: string, opts?: DocumentOptions): string {
  return compileDocumentHtml(markdown, (src, rOpts) => renderCanvas(src, rOpts), opts);
}

/**
 * Imperative helpers for custom HTML Artifacts:
 *   AntCanvas.bar("#el", { title: "Revenue", data: [{ Region: "EU", Q1: 120, Q2: 145 }] })
 */
export interface ImperativeOptions extends RenderOptions {
  title?: string;
  subtitle?: string;
  unit?: string;
  xunit?: string;
  x?: string;
  y?: string;
  palette?: string;
  direction?: "lr" | "tb";
  frontier?: VizSpec["frontier"];
  target?: number;
  stacked?: boolean;
  smooth?: boolean;
  databars?: boolean;
  heatmap?: boolean;
  note?: string;
  footer?: string;
  data?: Array<Record<string, unknown>> | Array<Array<unknown>>;
  columns?: string[];
  rows?: Array<Array<unknown>>;
  labels?: Array<string | number>;
  values?: Array<number | string> | Array<Array<number | string>>;
  series?: string[];
  datasets?: Array<{ label?: string; data?: Array<number | string> }>;
  source?: string;
}

function normalizeImperativeData(cfg: ImperativeOptions): Array<Record<string, unknown>> | Array<Array<unknown>> {
  if (Array.isArray(cfg.data)) {
    // Strip stray hex color columns (`color: "#3b82f6"`) that small models occasionally attach to chart rows.
    if (cfg.data.length > 0 && cfg.data[0] && typeof cfg.data[0] === "object" && !Array.isArray(cfg.data[0])) {
      return (cfg.data as Array<Record<string, unknown>>).map((row) => {
        const clean: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row)) {
          if (/^(?:color|fill|stroke|hex)$/i.test(k) && typeof v === "string" && /^#?[0-9a-f]{3,8}$/i.test(v.trim())) {
            continue;
          }
          clean[k] = v;
        }
        return clean;
      });
    }
    return cfg.data;
  }
  if (Array.isArray(cfg.rows)) {
    if (Array.isArray(cfg.columns) && cfg.columns.length) {
      return [cfg.columns, ...cfg.rows];
    }
    return cfg.rows;
  }
  if (Array.isArray(cfg.labels) && Array.isArray(cfg.datasets) && cfg.datasets.length) {
    const header = ["Label", ...cfg.datasets.map((d, i) => d.label || `Series ${i + 1}`)];
    const rows = cfg.labels.map((lbl, idx) => [
      String(lbl),
      ...cfg.datasets!.map((d) => (Array.isArray(d.data) ? d.data[idx] ?? "" : "")),
    ]);
    return [header, ...rows];
  }
  if (Array.isArray(cfg.labels) && Array.isArray(cfg.values)) {
    if (cfg.values.length > 0 && Array.isArray(cfg.values[0])) {
      const seriesArrays = cfg.values as Array<Array<number | string>>;
      const names = Array.isArray(cfg.series) ? cfg.series : [];
      const header = ["Label", ...seriesArrays.map((_, i) => names[i] || `Series ${i + 1}`)];
      const rows = cfg.labels.map((lbl, idx) => [
        String(lbl),
        ...seriesArrays.map((arr) => (Array.isArray(arr) ? arr[idx] ?? "" : "")),
      ]);
      return [header, ...rows];
    }
    const header = ["Label", cfg.unit ? `Value (${cfg.unit})` : "Value"];
    const rows = cfg.labels.map((lbl, idx) => [String(lbl), (cfg.values as Array<number | string>)[idx] ?? ""]);
    return [header, ...rows];
  }
  return [];
}

function cleanHeaderValue(v: string): string {
  return String(v).replace(/[\r\n]+/g, " ").trim();
}

function imperativeToSource(type: string, cfg: ImperativeOptions): string {
  const lines = [`type: ${cleanHeaderValue(type)}`];
  if (cfg.title) lines.push(`title: ${cleanHeaderValue(cfg.title)}`);
  if (cfg.subtitle) lines.push(`sub: ${cleanHeaderValue(cfg.subtitle)}`);
  if (cfg.unit) lines.push(`unit: ${cleanHeaderValue(cfg.unit)}`);
  if (cfg.xunit) lines.push(`xunit: ${cleanHeaderValue(cfg.xunit)}`);
  if (cfg.x) lines.push(`x: ${cleanHeaderValue(cfg.x)}`);
  if (cfg.y) lines.push(`y: ${cleanHeaderValue(cfg.y)}`);
  if (cfg.palette) lines.push(`palette: ${cleanHeaderValue(cfg.palette)}`);
  if (cfg.direction) lines.push(`direction: ${cleanHeaderValue(cfg.direction)}`);
  if (cfg.frontier) lines.push(`frontier: ${cleanHeaderValue(cfg.frontier)}`);
  if (cfg.target !== undefined) lines.push(`target: ${cfg.target}`);
  if (cfg.stacked) lines.push(`stacked: true`);
  if (cfg.smooth) lines.push(`smooth: true`);
  if (cfg.databars) lines.push(`databars: true`);
  if (cfg.heatmap) lines.push(`heatmap: true`);
  if (cfg.note) lines.push(`note: ${cleanHeaderValue(cfg.note)}`);
  if (cfg.footer) lines.push(`footer: ${cleanHeaderValue(cfg.footer)}`);
  if (type === "flow" && typeof cfg.source === "string") {
    lines.push("---");
    lines.push(cfg.source);
    return lines.join("\n");
  }
  lines.push("");
  lines.push(JSON.stringify(normalizeImperativeData(cfg)));
  return lines.join("\n");
}

function isDomTarget(v: unknown): v is HTMLElement | string {
  if (typeof v === "string") return true;
  return Boolean(v && typeof v === "object" && "nodeType" in (v as Record<string, unknown>));
}

function makeHelper(type: string) {
  return (targetOrCfg: HTMLElement | string | ImperativeOptions, maybeCfg?: ImperativeOptions): HTMLElement | string | null => {
    if (isDomTarget(targetOrCfg) && maybeCfg && typeof maybeCfg === "object") {
      let stateCfg: ImperativeOptions = { ...maybeCfg };
      let currentHost: HTMLElement | string = targetOrCfg;
      const resolveHost = (): HTMLElement | null => {
        if (typeof currentHost === "string") {
          const found = document.querySelector<HTMLElement>(currentHost);
          if (found) currentHost = found;
          return found;
        }
        return currentHost;
      };
      const mountCurrent = () => {
        const hostBefore = resolveHost();
        const mounted = mountCanvas(hostBefore || currentHost, imperativeToSource(type, stateCfg), stateCfg);
        if (mounted?.parentElement) {
          currentHost = mounted.parentElement;
        } else if (typeof targetOrCfg === "string") {
          const swapped = document.querySelector<HTMLElement>(targetOrCfg);
          if (swapped) currentHost = swapped;
        } else if (hostBefore && !hostBefore.isConnected && hostBefore.id) {
          const swapped = document.getElementById(hostBefore.id);
          if (swapped) currentHost = swapped;
        }
        return mounted;
      };
      const card = mountCurrent();
      const handle = (card || resolveHost()) as (HTMLElement & { update?: (next?: ImperativeOptions) => HTMLElement | null }) | null;
      if (handle) {
        const updateFn = (next?: ImperativeOptions) => {
          if (next && typeof next === "object") stateCfg = { ...stateCfg, ...next };
          const nextCard = mountCurrent();
          if (nextCard) {
            (nextCard as HTMLElement & { update?: typeof updateFn }).update = updateFn;
          }
          return nextCard;
        };
        handle.update = updateFn;
      }
      return handle;
    }
    const cfg = (maybeCfg && typeof maybeCfg === "object" ? maybeCfg : targetOrCfg) as ImperativeOptions;
    if (!cfg || typeof cfg !== "object") return "";
    return renderCanvas(imperativeToSource(type, cfg), cfg);
  };
}

export const bar = makeHelper("bar");
export const column = makeHelper("column");
export const line = makeHelper("line");
export const area = makeHelper("area");
export const scatter = makeHelper("scatter");
export const donut = makeHelper("donut");
export const stack = makeHelper("stack");
export const kpi = makeHelper("kpi");
export const table = makeHelper("table");
export const flow = makeHelper("flow");

/** Polymorphic chart helper (`AntCanvas.render("#el", { type: "line", ... })` or `AntCanvas.renderChart(...)`). */
export function renderChart(
  targetOrCfg: HTMLElement | string | (ImperativeOptions & { type?: string }),
  maybeCfg?: ImperativeOptions & { type?: string }
): HTMLElement | string | null {
  const cfg = (maybeCfg && typeof maybeCfg === "object" ? maybeCfg : targetOrCfg) as ImperativeOptions & { type?: string };
  if (!cfg || typeof cfg !== "object") return "";
  const t = String(cfg.type || "bar").toLowerCase();
  return makeHelper(t)(targetOrCfg, maybeCfg);
}

export const AntCanvas = {
  parseViz,
  parseFlowGraph,
  parseAppSpec,
  validateViz,
  validateAppSpec,
  validateScratchpad,
  normalizeScratchpadSvg,
  patchScratchpadContent,
  buildScratchpadHtml,
  SCRATCHPAD_KIT_CSS,
  renderCanvas,
  renderViz,
  renderStreamingSkeleton,
  mountCanvas,
  mountViz,
  hydrateCard,
  hydrateAll,
  compileDocument,
  parseDocumentFrontmatter,
  resolveTheme,
  themeToCssVars,
  THEME_PRESETS,
  CHART_PALETTES,
  registerRenderer,
  getRenderer,
  listRenderers,
  bar,
  column,
  line,
  area,
  scatter,
  donut,
  stack,
  kpi,
  table,
  flow,
  render: renderChart,
  renderChart,
};

export default AntCanvas;
