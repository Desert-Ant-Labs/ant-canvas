import { esc, escAttr, slugify, toAlignedMarkdown, toCSV, toTSV } from "../format.js";
import { themeToCssVars } from "../theme.js";
import type { RenderOptions, ResolvedTheme, VizSpec } from "../types.js";

let globalSeq = 0;

export function nextId(prefix = "av"): string {
  globalSeq = (globalSeq + 1) % 1_000_000;
  return `${prefix}-${globalSeq}`;
}

export function seriesColorVar(idx: number): string {
  return `var(--av-s${(idx % 9) + 1})`;
}

export function seriesInkVar(idx: number): string {
  return `var(--av-s${(idx % 9) + 1}-ink)`;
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

const ICON_COPY = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2.5"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const ICON_MORE = `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.75"/><circle cx="12" cy="12" r="1.75"/><circle cx="19" cy="12" r="1.75"/></svg>`;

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

  // Primary one-click action: copy table for tables, copy 2x image for charts and KPIs.
  const primaryAction = spec.type === "table" && exp.md ? "copy-table" : canRenderImage ? "copy-png" : exp.csv ? "csv" : "";
  const primaryTitle =
    primaryAction === "copy-table"
      ? "Copy table (Markdown & Sheets)"
      : primaryAction === "copy-png"
        ? "Copy image"
        : "Copy CSV";

  const copyGroup: string[] = [];
  if (canRenderImage) {
    copyGroup.push(`<button class="av-menu-item" type="button" role="menuitem" data-av-action="copy-png">Copy Image</button>`);
  }
  if (exp.md) {
    copyGroup.push(`<button class="av-menu-item" type="button" role="menuitem" data-av-action="copy-table">Copy Table</button>`);
  }
  if (exp.csv) {
    copyGroup.push(`<button class="av-menu-item" type="button" role="menuitem" data-av-action="csv">Copy CSV</button>`);
  }

  const saveGroup: string[] = [];
  if (canRenderImage) {
    saveGroup.push(`<button class="av-menu-item" type="button" role="menuitem" data-av-action="png">Save PNG</button>`);
  }
  if (hasSvg) {
    saveGroup.push(`<button class="av-menu-item" type="button" role="menuitem" data-av-action="svg">Save SVG</button>`);
  }
  if (exp.csv) {
    saveGroup.push(`<button class="av-menu-item" type="button" role="menuitem" data-av-action="save-csv">Save CSV</button>`);
  }

  const sourceGroup: string[] = [];
  if (renderOptions?.includeSource !== false && spec.rawSource) {
    sourceGroup.push(`<button class="av-menu-item" type="button" role="menuitem" data-av-action="source">View Source Data</button>`);
  }

  const groups = [copyGroup, saveGroup, sourceGroup].filter((g) => g.length > 0);
  const menuHtml = groups.map((g) => g.join("")).join(`<div class="av-menu-sep" role="separator"></div>`);

  const toolbarHtml = showToolbar && (primaryAction || menuHtml)
    ? `<div class="av-toolbar" role="toolbar" aria-label="Visual actions">` +
        (primaryAction
          ? `<button class="av-icon-btn" type="button" data-av-action="${primaryAction}" title="${escAttr(primaryTitle)}" aria-label="${escAttr(primaryTitle)}">${ICON_COPY}</button>`
          : "") +
        (menuHtml
          ? `<div class="av-menu-wrap">` +
              `<button class="av-icon-btn" type="button" data-av-menu-trigger="more" aria-haspopup="menu" aria-expanded="false" title="More actions" aria-label="More actions">${ICON_MORE}</button>` +
              `<div class="av-menu" role="menu" data-av-menu="more" hidden>${menuHtml}</div>` +
            `</div>`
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

  const headHtml = headLeft
    ? `<div class="av-head">${headLeft}${toolbarHtml}</div>`
    : toolbarHtml
      ? `<div class="av-head av-head--floating">${toolbarHtml}</div>`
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

  const styleVars = renderOptions?.inheritTheme && !spec.theme ? "" : themeToCssVars(theme);
  const darkAttr = theme.isDark ? "dark" : "light";

  return (
    `<figure class="av-card av-type-${spec.type}" data-av-root data-av-type="${spec.type}" data-av-slug="${escAttr(slug)}" data-av-theme="${darkAttr}"` +
      (exp.csv ? ` data-av-csv="${escAttr(exp.csv)}"` : "") +
      (exp.tsv ? ` data-av-tsv="${escAttr(exp.tsv)}"` : "") +
      (exp.md ? ` data-av-md="${escAttr(exp.md)}"` : "") +
      (styleVars ? ` style="${escAttr(styleVars)}"` : "") +
      `>` +
      headHtml +
      legendHtml +
      `<div class="av-body">${bodyHtml}</div>` +
      noteHtml +
      footerHtml +
      sourceDrawer +
    `</figure>`
  );
}
