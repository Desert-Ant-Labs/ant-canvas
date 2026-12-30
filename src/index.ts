import { compileDocumentHtml, parseDocumentFrontmatter } from "./document.js";
import { esc } from "./format.js";
import { parseViz, validateViz } from "./parser.js";
import { getRenderer, listRenderers, registerRenderer } from "./registry.js";
import { renderBarOrColumn } from "./renderers/bar.js";
import { renderCallout } from "./renderers/callout.js";
import { renderDonutOrStack } from "./renderers/donut.js";
import { renderGrid } from "./renderers/grid.js";
import { renderKpi } from "./renderers/kpi.js";
import { renderLineOrArea } from "./renderers/line.js";
import { renderScatter } from "./renderers/scatter.js";
import { renderTable } from "./renderers/table.js";
import { hydrateAll, hydrateCard, renderStreamingSkeleton } from "./runtime.js";
import { CHART_PALETTES, contrastRatio, contrastingInk, deriveSeriesFromAccent, resolveTheme, THEME_PRESETS, themeToCssVars } from "./theme.js";
import type { DocumentOptions, RenderOptions, ThemeInput, VizSpec } from "./types.js";

export type * from "./types.js";
export {
  CHART_PALETTES,
  contrastRatio,
  contrastingInk,
  deriveSeriesFromAccent,
  getRenderer,
  hydrateAll,
  hydrateCard,
  listRenderers,
  parseDocumentFrontmatter,
  parseViz,
  registerRenderer,
  renderStreamingSkeleton,
  resolveTheme,
  THEME_PRESETS,
  themeToCssVars,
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
registerRenderer("grid", (spec, theme, opts, renderChild) => renderGrid(spec, theme, renderChild || renderSpec, opts));

function renderSpec(spec: VizSpec, opts?: RenderOptions): string {
  const cascade: Array<ThemeInput | undefined> = [...(opts?.themeCascade || []), opts?.theme, spec.theme];
  const preferDark =
    typeof document !== "undefined" &&
    (document.documentElement.dataset.theme === "dark" || document.documentElement.dataset.avTheme === "dark");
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
  const el = typeof target === "string" ? document.querySelector<HTMLElement>(target) : target;
  if (!el) return null;
  el.innerHTML = renderCanvas(source, opts);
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
  frontier?: VizSpec["frontier"];
  target?: number;
  stacked?: boolean;
  smooth?: boolean;
  databars?: boolean;
  heatmap?: boolean;
  note?: string;
  footer?: string;
  data: Array<Record<string, unknown>> | string[][];
}

function imperativeToSource(type: string, cfg: ImperativeOptions): string {
  const lines = [`type: ${type}`];
  if (cfg.title) lines.push(`title: ${cfg.title}`);
  if (cfg.subtitle) lines.push(`sub: ${cfg.subtitle}`);
  if (cfg.unit) lines.push(`unit: ${cfg.unit}`);
  if (cfg.xunit) lines.push(`xunit: ${cfg.xunit}`);
  if (cfg.x) lines.push(`x: ${cfg.x}`);
  if (cfg.y) lines.push(`y: ${cfg.y}`);
  if (cfg.frontier) lines.push(`frontier: ${cfg.frontier}`);
  if (cfg.target !== undefined) lines.push(`target: ${cfg.target}`);
  if (cfg.stacked) lines.push(`stacked: true`);
  if (cfg.smooth) lines.push(`smooth: true`);
  if (cfg.databars) lines.push(`databars: true`);
  if (cfg.heatmap) lines.push(`heatmap: true`);
  if (cfg.note) lines.push(`note: ${cfg.note}`);
  if (cfg.footer) lines.push(`footer: ${cfg.footer}`);
  lines.push("");
  lines.push(JSON.stringify(cfg.data));
  return lines.join("\n");
}

function makeHelper(type: string) {
  return (target: HTMLElement | string, cfg: ImperativeOptions) => mountCanvas(target, imperativeToSource(type, cfg), cfg);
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

export const AntCanvas = {
  parseViz,
  validateViz,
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
};

export default AntCanvas;
