import { esc, escAttr, slugify, toAlignedMarkdown, toCSV, toTSV } from "../format.js";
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

export function buildSpecExportData(spec: VizSpec): { csv: string; tsv: string; md: string } {
  if (!spec.headers.length || !spec.rows.length) return { csv: "", tsv: "", md: "" };
  const headers = [spec.rowHeader || "Label", ...spec.headers];
  const rows = spec.rows.map((r) => [
    r.sub ? `${r.label} (${r.sub})` : r.label,
    ...r.cells.map((c) => c.text),
  ]);
  const numericCols = [
    false,
    ...spec.headers.map((_, idx) => {
      const nums = spec.rows.filter((r) => r.cells[idx]?.value !== null).length;
      return nums >= Math.max(1, Math.ceil(spec.rows.length * 0.6));
    }),
  ];
  return {
    csv: toCSV(headers, rows),
    tsv: toTSV(headers, rows),
    md: toAlignedMarkdown(headers, rows, numericCols),
  };
}

export function buildSpecCSV(spec: VizSpec): string {
  return buildSpecExportData(spec).csv;
}

const ICON_COPY = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const ICON_SAVE = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;
const ICON_DATA = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`;
const ICON_CHEV = `<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5"/></svg>`;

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
  const exp = buildSpecExportData(spec);
  const slug = slugify(spec.title || spec.type);
  const canRenderImage = hasSvg || spec.type === "table" || spec.type === "kpi";

  const copyItems: string[] = [];
  if (canRenderImage) {
    copyItems.push(`<button class="av-menu-item" type="button" role="menuitem" data-av-action="copy-png">Copy Image</button>`);
  }
  if (exp.md) {
    copyItems.push(`<button class="av-menu-item" type="button" role="menuitem" data-av-action="copy-table">Copy Table (Markdown &amp; Sheets)</button>`);
  }
  if (exp.csv) {
    copyItems.push(`<button class="av-menu-item" type="button" role="menuitem" data-av-action="csv">Copy CSV</button>`);
  }

  const saveItems: string[] = [];
  if (canRenderImage) {
    saveItems.push(`<button class="av-menu-item" type="button" role="menuitem" data-av-action="png">Save PNG (2x)</button>`);
  }
  if (hasSvg) {
    saveItems.push(`<button class="av-menu-item" type="button" role="menuitem" data-av-action="svg">Save SVG</button>`);
  }
  if (exp.csv) {
    saveItems.push(`<button class="av-menu-item" type="button" role="menuitem" data-av-action="save-csv">Save CSV</button>`);
  }

  const toolbarHtml = showToolbar
    ? `<div class="av-toolbar" role="toolbar" aria-label="Visual actions">` +
        (copyItems.length
          ? `<div class="av-menu-wrap">` +
              `<button class="av-tool-btn" type="button" data-av-menu-trigger="copy" aria-haspopup="menu" aria-expanded="false">${ICON_COPY}<span>Copy</span>${ICON_CHEV}</button>` +
              `<div class="av-menu" role="menu" data-av-menu="copy" hidden>${copyItems.join("")}</div>` +
            `</div>`
          : "") +
        (saveItems.length
          ? `<div class="av-menu-wrap">` +
              `<button class="av-tool-btn" type="button" data-av-menu-trigger="save" aria-haspopup="menu" aria-expanded="false">${ICON_SAVE}<span>Save</span>${ICON_CHEV}</button>` +
              `<div class="av-menu" role="menu" data-av-menu="save" hidden>${saveItems.join("")}</div>` +
            `</div>`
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
      (exp.csv ? ` data-av-csv="${escAttr(exp.csv)}"` : "") +
      (exp.tsv ? ` data-av-tsv="${escAttr(exp.tsv)}"` : "") +
      (exp.md ? ` data-av-md="${escAttr(exp.md)}"` : "") +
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
