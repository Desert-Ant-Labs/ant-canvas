import { buildAxis, esc, escAttr, formatCompactNumber, normalizeUnitSpec } from "../format.js";
import { estimateTextWidth } from "../layout.js";
import type { RenderOptions, ResolvedTheme, VizSpec } from "../types.js";
import { renderLegend, seriesColorVar, wrapCard } from "./chrome.js";

function commonPrefix(spec: VizSpec): string {
  const prefixes = new Set(
    spec.rows.flatMap((r) => r.cells.filter((c) => c.value !== null && c.isCurrency).map((c) => c.prefix))
  );
  return prefixes.size === 1 ? [...prefixes][0] : "";
}

function formatBarValueLabel(rawText: string, unit: string): string {
  const t = rawText.trim();
  if (!t || !unit.trim()) return t;
  // Preserve cells that already carry their own explicit percentage unit (e.g. "+10.3%").
  if (/%$/.test(t) || /pp$/i.test(t)) return t;
  const norm = normalizeUnitSpec(unit);
  let out = t;
  if (norm.prefix && !/^[+-]?[€$£¥]/.test(out)) {
    out = out.startsWith("-") ? `-${norm.prefix}${out.slice(1)}` : `${norm.prefix}${out}`;
  }
  if (norm.unit && !out.toLowerCase().endsWith(norm.unit.toLowerCase()) && /^(%|s|ms|x|k|m|b|t|gb|mb|kb)$/i.test(norm.unit)) {
    out = `${out}${norm.unit}`;
  }
  return out;
}

function renderHorizontalBars(spec: VizSpec, theme: ResolvedTheme, opts?: RenderOptions): string {
  const nSeries = spec.headers.length;
  const stacked = spec.stacked && nSeries > 1;
  const prefix = commonPrefix(spec);

  const values: number[] = [];
  if (stacked) {
    for (const row of spec.rows) {
      let posSum = 0;
      let negSum = 0;
      for (const c of row.cells) {
        if (c.value === null) continue;
        if (c.value >= 0) posSum += c.value;
        else negSum += c.value;
      }
      values.push(posSum);
      if (negSum < 0) values.push(negSum);
    }
  } else {
    for (const row of spec.rows) {
      for (const c of row.cells) {
        if (c.value !== null) values.push(c.value);
      }
    }
  }
  if (spec.target !== null) values.push(spec.target);

  const axis = buildAxis({
    values,
    min: spec.min,
    max: spec.max,
    log: spec.scale === "log",
    unit: spec.unit,
    prefix,
    tickCount: 4,
    includeZero: spec.scale !== "log",
  });

  const compact = Boolean(opts?.compact);
  const W = opts?.width && opts.width > 0 ? Math.max(270, Math.min(760, Math.round(opts.width))) : compact ? 540 : 720;
  const narrow = W < 440;
  const maxLabelCap = narrow ? Math.round(W * 0.36) : compact ? 156 : 236;
  const maxLabelW = Math.min(
    maxLabelCap,
    Math.max(narrow ? 64 : 76, ...spec.rows.map((r) => Math.max(estimateTextWidth(r.label, 12.5), estimateTextWidth(r.sub, 10.5)) + 16))
  );
  const maxValW = Math.min(
    narrow ? 68 : compact ? 84 : 116,
    Math.max(
      46,
      ...spec.rows.flatMap((r) => r.cells.map((c) => estimateTextWidth(formatBarValueLabel(c.text, spec.unit), 11.5) + 12))
    )
  );

  const padL = maxLabelW;
  const padR = stacked ? (narrow ? 44 : 56) : maxValW;
  const padT = spec.target !== null ? 24 : 10;
  const padB = 30;
  const plotW = Math.max(110, W - padL - padR);

  const barH = stacked ? 22 : nSeries === 1 ? 18 : nSeries === 2 ? 13 : 11;
  const barGap = stacked ? 0 : 4;
  const groupH = stacked ? Math.max(32, barH + 8) : Math.max(30, nSeries * barH + (nSeries - 1) * barGap);
  const rowGap = 16;
  const plotH = spec.rows.length * groupH + Math.max(0, spec.rows.length - 1) * rowGap;
  const H = padT + plotH + padB;

  const xOf = (v: number) => padL + axis.at(v) * plotW;
  const zeroX = axis.min < 0 && axis.max > 0 ? xOf(0) : padL;

  const svg: string[] = [];
  svg.push(
    `<svg class="av-svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${escAttr(spec.title || "Bar chart")}">`
  );

  // Vertical gridlines & bottom ticks
  for (const t of axis.ticks) {
    const gx = padL + t.pos * plotW;
    svg.push(
      `<line class="av-grid${t.isZero ? " is-zero" : ""}" x1="${gx.toFixed(1)}" y1="${padT - 4}" x2="${gx.toFixed(1)}" y2="${(padT + plotH + 4).toFixed(1)}"/>`
    );
    svg.push(
      `<text class="av-tick" x="${gx.toFixed(1)}" y="${(padT + plotH + 20).toFixed(1)}" text-anchor="middle">${esc(t.label)}</text>`
    );
  }

  // Optional target reference line
  if (spec.target !== null) {
    const tx = xOf(spec.target);
    svg.push(
      `<line class="av-target-line" x1="${tx.toFixed(1)}" y1="${padT - 6}" x2="${tx.toFixed(1)}" y2="${(padT + plotH + 4).toFixed(1)}"/>`
    );
    svg.push(
      `<text class="av-target-label" x="${tx.toFixed(1)}" y="${padT - 10}" text-anchor="middle">${esc(spec.targetLabel)}</text>`
    );
  }

  // Rows
  spec.rows.forEach((row, rIdx) => {
    const gy = padT + rIdx * (groupH + rowGap);
    const midY = gy + groupH / 2;

    // Subtle row separator hairline
    if (rIdx > 0) {
      const sepY = gy - rowGap / 2;
      svg.push(`<line class="av-row-sep" x1="0" y1="${sepY.toFixed(1)}" x2="${W}" y2="${sepY.toFixed(1)}"/>`);
    }

    // Left category label + optional sublabel (ellipsis-guarded so long labels never clip)
    const maxChars = Math.max(14, Math.floor((padL - 16) / 6.3));
    const displayLabel = row.label.length > maxChars ? row.label.slice(0, maxChars - 1).trimEnd() + "\u2026" : row.label;
    const displaySub = row.sub.length > maxChars + 4 ? row.sub.slice(0, maxChars + 3).trimEnd() + "\u2026" : row.sub;
    if (row.sub) {
      svg.push(
        `<text class="av-cat" x="${padL - 12}" y="${(midY - 3).toFixed(1)}" text-anchor="end">${esc(displayLabel)}</text>`
      );
      svg.push(
        `<text class="av-cat-sub" x="${padL - 12}" y="${(midY + 11).toFixed(1)}" text-anchor="end">${esc(displaySub)}</text>`
      );
    } else {
      svg.push(
        `<text class="av-cat" x="${padL - 12}" y="${(midY + 4).toFixed(1)}" text-anchor="end">${esc(displayLabel)}</text>`
      );
    }

    if (stacked) {
      let posAcc = 0;
      let negAcc = 0;
      const by = gy + (groupH - barH) / 2;
      row.cells.forEach((cell, sIdx) => {
        if (cell.value === null || cell.value === 0) return;
        const v = cell.value;
        const x0 = v >= 0 ? xOf(posAcc) : xOf(negAcc + v);
        const x1 = v >= 0 ? xOf(posAcc + v) : xOf(negAcc);
        if (v >= 0) posAcc += v;
        else negAcc += v;
        const bw = Math.max(1.5, x1 - x0 - 1.5);
        const tip = `${row.label} · ${spec.headers[sIdx]}: ${cell.text}`;
        const barRx = Math.min(4.5, +(barH * 0.28).toFixed(1));
        svg.push(
          `<rect class="av-bar" data-series-idx="${sIdx}" data-tip="${escAttr(tip)}" x="${x0.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${barH}" rx="${barRx}" fill="${seriesColorVar(sIdx)}"/>`
        );
      });
      const total = posAcc + negAcc;
      const endX = xOf(posAcc) + 8;
      svg.push(
        `<text class="av-val" x="${endX.toFixed(1)}" y="${(by + barH / 2 + 4).toFixed(1)}" text-anchor="start">${esc(formatCompactNumber(total, spec.unit, prefix))}</text>`
      );
    } else {
      const startY = gy + (groupH - (nSeries * barH + (nSeries - 1) * barGap)) / 2;
      row.cells.forEach((cell, sIdx) => {
        const by = startY + sIdx * (barH + barGap);
        if (cell.value === null) {
          svg.push(
            `<text class="av-val is-muted" x="${(zeroX + 6).toFixed(1)}" y="${(by + barH / 2 + 3.5).toFixed(1)}" text-anchor="start">${esc(cell.text || "n/a")}</text>`
          );
          return;
        }
        const vx = xOf(cell.value);
        const leftX = Math.min(zeroX, vx);
        const bw = Math.max(2, Math.abs(vx - zeroX));
        const fill = nSeries === 1 && cell.value < 0 ? "var(--av-negative)" : seriesColorVar(sIdx);
        const tip = nSeries > 1 ? `${row.label} · ${spec.headers[sIdx]}: ${cell.text}` : `${row.label}: ${cell.text}`;
        const barRx = Math.min(4.5, +(barH * 0.28).toFixed(1));
        svg.push(
          `<rect class="av-bar" data-series-idx="${sIdx}" data-tip="${escAttr(tip)}" x="${leftX.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${barH}" rx="${barRx}" fill="${fill}"/>`
        );
        const valX = cell.value >= 0 ? leftX + bw + 8 : leftX - 8;
        const anchor = cell.value >= 0 ? "start" : "end";
        const valLabel = formatBarValueLabel(cell.text, spec.unit);
        const valCls = nSeries > 1 && sIdx > 0 ? " is-secondary" : " is-primary";
        svg.push(
          `<text class="av-val${valCls}" data-series-idx="${sIdx}" x="${valX.toFixed(1)}" y="${(by + barH / 2 + 4).toFixed(1)}" text-anchor="${anchor}">${esc(valLabel)}</text>`
        );
      });
    }
  });

  svg.push(`</svg>`);
  const legendHtml = renderLegend(spec.headers, spec.highlight);
  return wrapCard({ spec, theme, bodyHtml: svg.join(""), legendHtml, renderOptions: opts, hasSvg: true });
}

function renderColumns(spec: VizSpec, theme: ResolvedTheme, opts?: RenderOptions): string {
  // Automatically fall back to horizontal bars when there are too many categories for crisp columns
  if (spec.rows.length > 10) {
    return renderHorizontalBars(spec, theme, opts);
  }
  const nSeries = spec.headers.length;
  const stacked = spec.stacked && nSeries > 1;
  const prefix = commonPrefix(spec);

  const values: number[] = [];
  if (stacked) {
    for (const row of spec.rows) {
      let posSum = 0;
      let negSum = 0;
      for (const c of row.cells) {
        if (c.value === null) continue;
        if (c.value >= 0) posSum += c.value;
        else negSum += c.value;
      }
      values.push(posSum);
      if (negSum < 0) values.push(negSum);
    }
  } else {
    for (const row of spec.rows) {
      for (const c of row.cells) {
        if (c.value !== null) values.push(c.value);
      }
    }
  }
  if (spec.target !== null) values.push(spec.target);

  const axis = buildAxis({
    values,
    min: spec.min,
    max: spec.max,
    log: spec.scale === "log",
    unit: spec.unit,
    prefix,
    tickCount: 4,
    includeZero: spec.scale !== "log",
  });

  const compact = Boolean(opts?.compact);
  const W = opts?.width && opts.width > 0 ? Math.max(270, Math.min(760, Math.round(opts.width))) : compact ? 540 : 720;
  const tickW = Math.max(38, ...axis.ticks.map((t) => estimateTextWidth(t.label, 11, true) + 10));
  const padL = tickW;
  const padR = 14;
  const padT = 24;
  const hasSub = spec.rows.some((r) => Boolean(r.sub));
  const padB = hasSub ? 48 : 34;
  const plotW = Math.max(140, W - padL - padR);
  const plotH = compact ? 210 : 240;
  const H = padT + plotH + padB;

  const yOf = (v: number) => padT + (1 - axis.at(v)) * plotH;
  const zeroY = axis.min < 0 && axis.max > 0 ? yOf(0) : padT + plotH;

  const svg: string[] = [];
  svg.push(
    `<svg class="av-svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${escAttr(spec.title || "Column chart")}">`
  );

  // Horizontal gridlines & left ticks
  for (const t of axis.ticks) {
    const gy = padT + (1 - t.pos) * plotH;
    svg.push(
      `<line class="av-grid${t.isZero ? " is-zero" : ""}" x1="${padL}" y1="${gy.toFixed(1)}" x2="${W - padR}" y2="${gy.toFixed(1)}"/>`
    );
    svg.push(
      `<text class="av-tick" x="${padL - 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end">${esc(t.label)}</text>`
    );
  }

  // Target reference line (place label on whichever side has lower bars so it stays clear)
  if (spec.target !== null) {
    const ty = yOf(spec.target);
    const firstMax = Math.max(...(spec.rows[0]?.cells.map((c) => c.value ?? 0) || [0]));
    const lastMax = Math.max(...(spec.rows[spec.rows.length - 1]?.cells.map((c) => c.value ?? 0) || [0]));
    const placeLeft = firstMax <= lastMax;
    svg.push(
      `<line class="av-target-line" x1="${padL}" y1="${ty.toFixed(1)}" x2="${W - padR}" y2="${ty.toFixed(1)}"/>`
    );
    svg.push(
      `<text class="av-target-label" x="${placeLeft ? padL + 6 : W - padR - 4}" y="${(ty - 6).toFixed(1)}" text-anchor="${placeLeft ? "start" : "end"}">${esc(spec.targetLabel)}</text>`
    );
  }

  const slotW = plotW / Math.max(1, spec.rows.length);
  const maxBarW = stacked ? 34 : Math.min(26, Math.max(10, (slotW * 0.62) / Math.max(1, nSeries) - 3));
  const gap = 3;

  spec.rows.forEach((row, rIdx) => {
    const cx = padL + slotW * (rIdx + 0.5);

    if (stacked) {
      let posAcc = 0;
      let negAcc = 0;
      const bw = Math.min(34, slotW * 0.5);
      const bx = cx - bw / 2;
      row.cells.forEach((cell, sIdx) => {
        if (cell.value === null || cell.value === 0) return;
        const v = cell.value;
        const yTop = v >= 0 ? yOf(posAcc + v) : yOf(negAcc);
        const yBot = v >= 0 ? yOf(posAcc) : yOf(negAcc + v);
        if (v >= 0) posAcc += v;
        else negAcc += v;
        const bh = Math.max(1.5, yBot - yTop - 1.5);
        const tip = `${row.label} · ${spec.headers[sIdx]}: ${cell.text}`;
        const colRx = Math.min(7, +(bw * 0.22).toFixed(1));
        svg.push(
          `<rect class="av-bar" data-series-idx="${sIdx}" data-tip="${escAttr(tip)}" x="${bx.toFixed(1)}" y="${yTop.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="${colRx}" fill="${seriesColorVar(sIdx)}"/>`
        );
      });
      const total = posAcc + negAcc;
      svg.push(
        `<text class="av-val" x="${cx.toFixed(1)}" y="${(yOf(posAcc) - 6).toFixed(1)}" text-anchor="middle">${esc(formatCompactNumber(total, spec.unit, prefix))}</text>`
      );
    } else {
      const groupW = nSeries * maxBarW + (nSeries - 1) * gap;
      const startX = cx - groupW / 2;
      row.cells.forEach((cell, sIdx) => {
        if (cell.value === null) return;
        const bx = startX + sIdx * (maxBarW + gap);
        const vy = yOf(cell.value);
        const topY = Math.min(zeroY, vy);
        const bh = Math.max(2, Math.abs(vy - zeroY));
        const fill = nSeries === 1 && cell.value < 0 ? "var(--av-negative)" : seriesColorVar(sIdx);
        const tip = nSeries > 1 ? `${row.label} · ${spec.headers[sIdx]}: ${cell.text}` : `${row.label}: ${cell.text}`;
        const colRx = Math.min(4.5, +(maxBarW * 0.2).toFixed(1));
        svg.push(
          `<rect class="av-bar" data-series-idx="${sIdx}" data-tip="${escAttr(tip)}" x="${bx.toFixed(1)}" y="${topY.toFixed(1)}" width="${maxBarW.toFixed(1)}" height="${bh.toFixed(1)}" rx="${colRx}" fill="${fill}"/>`
        );
        if (nSeries <= 3 && maxBarW >= 18) {
          const ly = cell.value >= 0 ? topY - 6 : topY + bh + 12;
          const colLabel = formatBarValueLabel(cell.text, spec.unit);
          svg.push(
            `<text class="av-val-sm${sIdx === 0 ? " is-primary" : ""}" data-series-idx="${sIdx}" x="${(bx + maxBarW / 2).toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle">${esc(colLabel)}</text>`
          );
        }
      });
    }

    // Category label on X-axis
    const maxChars = Math.max(8, Math.floor(slotW / 6.8));
    const displayLabel = row.label.length > maxChars ? `${row.label.slice(0, maxChars - 1)}…` : row.label;
    svg.push(
      `<text class="av-cat-x" x="${cx.toFixed(1)}" y="${(padT + plotH + 19).toFixed(1)}" text-anchor="middle">${esc(displayLabel)}</text>`
    );
    if (row.sub) {
      svg.push(
        `<text class="av-cat-sub" x="${cx.toFixed(1)}" y="${(padT + plotH + 33).toFixed(1)}" text-anchor="middle">${esc(row.sub)}</text>`
      );
    }
  });

  svg.push(`</svg>`);
  const legendHtml = renderLegend(spec.headers, spec.highlight);
  return wrapCard({ spec, theme, bodyHtml: svg.join(""), legendHtml, renderOptions: opts, hasSvg: true });
}

export function renderBarOrColumn(spec: VizSpec, theme: ResolvedTheme, opts?: RenderOptions): string {
  return spec.type === "column" ? renderColumns(spec, theme, opts) : renderHorizontalBars(spec, theme, opts);
}
