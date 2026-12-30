import { esc, escAttr } from "../format.js";
import type { RenderOptions, ResolvedTheme, VizSpec } from "../types.js";
import { wrapCard } from "./chrome.js";

export function renderTable(spec: VizSpec, theme: ResolvedTheme, opts?: RenderOptions): string {
  const nCols = spec.headers.length;
  // Per-column numeric statistics and adaptive text wrapping classification
  const colStats = spec.headers.map((_, cIdx) => {
    const nums = spec.rows
      .map((r) => r.cells[cIdx]?.value)
      .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
    const isNumeric = nums.length >= Math.max(1, Math.ceil(spec.rows.length * 0.6));
    const maxLen = Math.max(
      spec.headers[cIdx]?.length || 0,
      ...spec.rows.map((r) => (r.cells[cIdx]?.text || "").length)
    );
    const min = nums.length ? Math.min(...nums) : 0;
    const max = nums.length ? Math.max(...nums) : 1;
    const absMax = nums.length ? Math.max(...nums.map((n) => Math.abs(n))) : 1;
    return { isNumeric, isShortText: !isNumeric && maxLen <= 28, min, max, absMax: Math.max(1e-9, absMax) };
  });
  const firstColMaxLen = Math.max(
    spec.rowHeader.length,
    ...spec.rows.map((r) => Math.max(r.label.length, r.sub.length))
  );
  const firstColCls = firstColMaxLen <= 28 ? " is-nowrap" : " is-wrap";

  const sortable = spec.interactive;
  const showSearch = spec.interactive && spec.searchable;

  const rowWord = spec.rows.length === 1 ? "row" : "rows";
  const controlsHtml = showSearch
    ? `<div class="av-table-bar">` +
        `<div class="av-table-search-wrap">` +
          `<svg class="av-table-search-icon" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>` +
          `<input class="av-table-search" type="search" data-av-table-search placeholder="Filter rows..." aria-label="Filter table rows" autocomplete="off" spellcheck="false">` +
          `<button class="av-table-search-clear" type="button" data-av-table-clear aria-label="Clear filter" hidden>` +
            `<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>` +
          `</button>` +
        `</div>` +
        `<span class="av-table-count" data-av-table-count>${spec.rows.length} ${rowWord}</span>` +
      `</div>`
    : "";

  const SORT_IND_SVG =
    `<span class="av-sort-ind" aria-hidden="true">` +
      `<svg class="av-sort-svg" width="9" height="11" viewBox="0 0 10 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">` +
        `<path class="av-sort-up" d="M2.2 4.6L5 1.8l2.8 2.8"/>` +
        `<path class="av-sort-down" d="M2.2 7.4L5 10.2l2.8-2.8"/>` +
      `</svg>` +
    `</span>`;

  const thFirst = sortable
    ? `<th class="av-th is-sortable" data-av-sort-col="0" data-av-sort-type="text" scope="col"><button class="av-sort-btn" type="button"><span>${esc(spec.rowHeader)}</span>${SORT_IND_SVG}</button></th>`
    : `<th class="av-th" scope="col">${esc(spec.rowHeader)}</th>`;

  const thRest = spec.headers
    .map((h, idx) => {
      const stat = colStats[idx];
      const alignCls = stat.isNumeric ? " is-num" : "";
      const sortType = stat.isNumeric ? "num" : "text";
      if (!sortable) {
        return `<th class="av-th${alignCls}" scope="col">${esc(h)}</th>`;
      }
      return `<th class="av-th${alignCls} is-sortable" data-av-sort-col="${idx + 1}" data-av-sort-type="${sortType}" scope="col"><button class="av-sort-btn" type="button"><span>${esc(h)}</span>${SORT_IND_SVG}</button></th>`;
    })
    .join("");

  const firstNumColIdx = colStats.findIndex((s) => s.isNumeric);

  const trs = spec.rows
    .map((row, rIdx) => {
      const searchBlob = [row.label, row.sub, ...row.cells.map((c) => c.text)].join(" ").toLowerCase();
      const firstKey = row.sub ? `${row.label} ${row.sub}` : row.label;
      const tdFirst =
        `<td class="av-td av-td-label${firstColCls}" data-av-val="${escAttr(firstKey.toLowerCase())}">` +
          `<span class="av-cell-main">${esc(row.label)}</span>` +
          (row.sub ? `<span class="av-cell-sub">${esc(row.sub)}</span>` : "") +
        `</td>`;

      const tdRest = row.cells
        .map((cell, cIdx) => {
          const stat = colStats[cIdx];
          const isPrimaryNum = stat.isNumeric && cIdx === firstNumColIdx;
          const isSecondaryNum = stat.isNumeric && cIdx !== firstNumColIdx;
          const alignCls = stat.isNumeric
            ? ` is-num${isPrimaryNum ? " is-primary-col" : " is-secondary-col"}`
            : stat.isShortText
              ? " is-nowrap"
              : " is-wrap";
          const boldCls = cell.bold ? " is-best" : "";
          const sortVal =
            cell.value !== null
              ? String(cell.value)
              : cell.dateMs !== null
                ? String(cell.dateMs)
                : cell.text.toLowerCase();

          let inlineStyle = "";
          if (spec.heatmap && stat.isNumeric && cell.value !== null && stat.max > stat.min) {
            const norm = (cell.value - stat.min) / (stat.max - stat.min);
            if (isPrimaryNum) {
              const pct = Math.round((0.02 + norm * (spec.databars ? 0.06 : 0.09)) * 1000) / 10;
              inlineStyle = ` style="--av-cell-bg:color-mix(in srgb, var(--av-s1) ${pct}%, transparent)"`;
            } else {
              const pct = Math.round((0.01 + norm * (spec.databars ? 0.035 : 0.06)) * 1000) / 10;
              inlineStyle = ` style="--av-cell-bg:color-mix(in srgb, var(--av-ink) ${pct}%, transparent)"`;
            }
          }

          let inner = esc(cell.text);
          if (spec.databars && stat.isNumeric && cell.value !== null) {
            const pct = Math.min(100, Math.max(0, (Math.abs(cell.value) / stat.absMax) * 100));
            const barCls = cell.value < 0 ? " is-neg" : isSecondaryNum ? " is-secondary-bar" : "";
            inner =
              `<span class="av-databar-cell">` +
                `<span class="av-databar-val">${esc(cell.text)}</span>` +
                `<span class="av-databar-track"><span class="av-databar-fill${barCls}" style="width:${pct.toFixed(1)}%"></span></span>` +
              `</span>`;
          }

          return `<td class="av-td${alignCls}${boldCls}" data-av-val="${escAttr(sortVal)}"${inlineStyle}>${inner}</td>`;
        })
        .join("");

      return `<tr class="av-tr" data-av-row="${rIdx}" data-av-search="${escAttr(searchBlob)}">${tdFirst}${tdRest}</tr>`;
    })
    .join("");

  const emptyRow = `<tr class="av-tr-empty" data-av-table-empty hidden><td colspan="${nCols + 1}">No matching rows.</td></tr>`;

  const scrollCls = spec.rows.length > 20 ? "av-table-scroll is-long" : "av-table-scroll";
  const bodyHtml =
    controlsHtml +
    `<div class="${scrollCls}">` +
      `<table class="av-table" data-av-table>` +
        `<thead><tr>${thFirst}${thRest}</tr></thead>` +
        `<tbody>${trs}${emptyRow}</tbody>` +
      `</table>` +
    `</div>`;

  return wrapCard({ spec, theme, bodyHtml, renderOptions: opts, hasSvg: false });
}
