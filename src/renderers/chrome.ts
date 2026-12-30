import { esc, escAttr, slugify, toCSV } from "../format.js";
import { themeToCssVars } from "../theme.js";
import type { RenderOptions, ResolvedTheme, VizSpec } from "../types.js";

let globalSeq = 0;

export function nextId(prefix = "av"): string {
  globalSeq = (globalSeq + 1) % 1_000_000;
  return `${prefix}-${globalSeq}`;
}

export function seriesColorVar(idx: number): string {
  return `var(--av-s${(idx % 6) + 1})`;
}

export function seriesInkVar(idx: number): string {
  return `var(--av-s${(idx % 6) + 1}-ink)`;
}

export function renderLegend(names: string[], highlight = ""): string {
  if (names.length < 2) return "";
  const hiLower = highlight.trim().toLowerCase();
  const items = names
    .map((name, idx) => {
      const isHi = hiLower && name.toLowerCase() === hiLower;
      return (
        `<button class="av-leg-item${isHi ? " is-highlight" : ""}" type="button" data-av-legend="${idx}" aria-pressed="false">` +
          `<span class="av-leg-swatch" style="background:${seriesColorVar(idx)}"></span>` +
          `<span class="av-leg-label">${esc(name)}</span>` +
        `</button>`
      );
    })
    .join("");
  return `<div class="av-legend" role="group" aria-label="Series legend">${items}</div>`;
}

export function buildSpecCSV(spec: VizSpec): string {
  if (!spec.headers.length || !spec.rows.length) return "";
  const headers = [spec.rowHeader || "Label", ...spec.headers];
  const rows = spec.rows.map((r) => [
    r.sub ? `${r.label} (${r.sub})` : r.label,
    ...r.cells.map((c) => c.text),
  ]);
  return toCSV(headers, rows);
}

const ICON_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;
const ICON_IMG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>`;
const ICON_CSV = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const ICON_DATA = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`;

export function wrapCard(opts: {
  spec: VizSpec;
  theme: ResolvedTheme;
  bodyHtml: string;
  legendHtml?: string;
  renderOptions?: RenderOptions;
  hasSvg?: boolean;
}): string {
  const { spec, theme, bodyHtml, legendHtml = "", renderOptions, hasSvg = true } = opts;
  const showToolbar = renderOptions?.toolbar !== false && spec.type !== "callout" && spec.type !== "grid";
  const csv = buildSpecCSV(spec);
  const slug = slugify(spec.title || spec.type);

  const toolbarHtml = showToolbar
    ? `<div class="av-toolbar" role="toolbar" aria-label="Chart actions">` +
        (hasSvg
          ? `<button class="av-tool-btn" type="button" data-av-action="svg" title="Download SVG">${ICON_SVG}<span>SVG</span></button>` +
            `<button class="av-tool-btn" type="button" data-av-action="png" title="Download 2x PNG">${ICON_IMG}<span>PNG</span></button>`
          : "") +
        (csv
          ? `<button class="av-tool-btn" type="button" data-av-action="csv" title="Copy CSV">${ICON_CSV}<span>CSV</span></button>`
          : "") +
        (renderOptions?.includeSource !== false && spec.rawSource
          ? `<button class="av-tool-btn" type="button" data-av-action="source" aria-pressed="false" title="Toggle data source">${ICON_DATA}<span>Data</span></button>`
          : "") +
      `</div>`
    : "";

  const headLeft =
    spec.title || spec.subtitle
      ? `<div class="av-head-copy">` +
          (spec.title ? `<div class="av-title">${esc(spec.title)}</div>` : "") +
          (spec.subtitle ? `<div class="av-sub">${esc(spec.subtitle)}</div>` : "") +
        `</div>`
      : "";

  const headHtml =
    headLeft || toolbarHtml
      ? `<div class="av-head">${headLeft}${toolbarHtml}</div>`
      : "";

  const noteHtml = spec.note ? `<div class="av-note">${esc(spec.note)}</div>` : "";

  const footerLines = [...spec.footer];
  if (renderOptions?.showThemeFooter !== false && theme.footer && !footerLines.includes(theme.footer)) {
    footerLines.push(theme.footer);
  }
  const footerHtml = footerLines.length
    ? `<div class="av-foot">${footerLines.map((l) => `<div class="av-foot-line">${esc(l)}</div>`).join("")}</div>`
    : "";

  const sourceDrawer =
    renderOptions?.includeSource !== false && spec.rawSource
      ? `<pre class="av-source" hidden><code>${esc(spec.rawSource.trim())}</code></pre>`
      : "";

  const styleVars = themeToCssVars(theme);
  const darkAttr = theme.isDark ? "dark" : "light";

  return (
    `<figure class="av-card av-type-${spec.type}" data-av-root data-av-type="${spec.type}" data-av-slug="${escAttr(slug)}" data-av-theme="${darkAttr}"` +
      (csv ? ` data-av-csv="${escAttr(csv)}"` : "") +
      ` style="${escAttr(styleVars)}">` +
      headHtml +
      legendHtml +
      `<div class="av-body">${bodyHtml}</div>` +
      noteHtml +
      footerHtml +
      sourceDrawer +
    `</figure>`
  );
}
