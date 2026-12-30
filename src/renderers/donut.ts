import { esc, escAttr, formatCompactNumber } from "../format.js";
import { estimateTextWidth } from "../layout.js";
import type { RenderOptions, ResolvedTheme, VizSpec } from "../types.js";
import { renderLegend, seriesColorVar, seriesInkVar, wrapCard } from "./chrome.js";

function renderDonutChart(spec: VizSpec, theme: ResolvedTheme, opts?: RenderOptions): string {
  const prefix =
    spec.rows.every((r) => !r.cells[0] || r.cells[0].value === null || r.cells[0].isCurrency)
      ? spec.rows.find((r) => r.cells[0]?.isCurrency)?.cells[0]?.prefix || ""
      : "";

  const items = spec.rows
    .map((r) => ({
      label: r.label,
      sub: r.sub,
      value: Math.max(0, r.cells[0]?.value ?? 0),
      text: r.cells[0]?.text || "",
    }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);

  const total = items.reduce((acc, x) => acc + x.value, 0);
  if (total <= 0) {
    return wrapCard({ spec, theme, bodyHtml: `<div class="av-empty">No positive values to plot.</div>`, renderOptions: opts, hasSvg: false });
  }

  // Cap at maxSlices (default 5) and group tail into "Other" so donuts stay clean and legible
  const maxSlices = spec.maxSlices;
  const slices =
    items.length > maxSlices
      ? [
          ...items.slice(0, maxSlices - 1),
          {
            label: "Other",
            sub: `${items.length - (maxSlices - 1)} categories`,
            value: items.slice(maxSlices - 1).reduce((a, b) => a + b.value, 0),
            text: formatCompactNumber(
              items.slice(maxSlices - 1).reduce((a, b) => a + b.value, 0),
              spec.unit,
              prefix
            ),
          },
        ]
      : items;

  const size = 220;
  const cx = size / 2;
  const cy = size / 2;
  const outerR = 92;
  const innerR = 58;
  const gapAngle = slices.length > 1 ? 0.022 : 0;

  let angle = -Math.PI / 2;
  const paths: string[] = [];

  slices.forEach((sl, idx) => {
    const share = sl.value / total;
    const sweep = Math.max(0.01, share * Math.PI * 2 - gapAngle);
    const a0 = angle + gapAngle / 2;
    const a1 = a0 + sweep;
    angle += share * Math.PI * 2;

    const largeArc = sweep > Math.PI ? 1 : 0;
    const x0 = cx + outerR * Math.cos(a0);
    const y0 = cy + outerR * Math.sin(a0);
    const x1 = cx + outerR * Math.cos(a1);
    const y1 = cy + outerR * Math.sin(a1);
    const ix1 = cx + innerR * Math.cos(a1);
    const iy1 = cy + innerR * Math.sin(a1);
    const ix0 = cx + innerR * Math.cos(a0);
    const iy0 = cy + innerR * Math.sin(a0);

    const d =
      slices.length === 1
        ? `M${cx},${cy - outerR} A${outerR},${outerR} 0 1,1 ${cx - 0.01},${cy - outerR} Z M${cx},${cy - innerR} A${innerR},${innerR} 0 1,0 ${cx - 0.01},${cy - innerR} Z`
        : `M${x0.toFixed(2)},${y0.toFixed(2)} A${outerR},${outerR} 0 ${largeArc},1 ${x1.toFixed(2)},${y1.toFixed(2)} L${ix1.toFixed(2)},${iy1.toFixed(2)} A${innerR},${innerR} 0 ${largeArc},0 ${ix0.toFixed(2)},${iy0.toFixed(2)} Z`;

    const pctStr = `${(share * 100).toFixed(1)}%`;
    const tip = `${sl.label}: ${sl.text} (${pctStr})`;
    paths.push(
      `<path class="av-slice" data-series-idx="${idx}" data-tip="${escAttr(tip)}" d="${d}" fill="${seriesColorVar(idx)}"/>`
    );
  });

  const centerVal = formatCompactNumber(total, spec.unit, prefix);
  const svgHtml =
    `<svg class="av-svg av-donut-svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${escAttr(spec.title || "Donut chart")}">` +
      paths.join("") +
      `<text class="av-donut-total" x="${cx}" y="${cy - 2}" text-anchor="middle">${esc(centerVal)}</text>` +
      `<text class="av-donut-label" x="${cx}" y="${cy + 15}" text-anchor="middle">${esc(spec.headers[0] || "Total")}</text>` +
    `</svg>`;

  const sideList = slices
    .map((sl, idx) => {
      const pctStr = `${((sl.value / total) * 100).toFixed(1)}%`;
      return (
        `<button class="av-donut-row" type="button" data-av-legend="${idx}" aria-pressed="false">` +
          `<span class="av-leg-swatch" style="background:${seriesColorVar(idx)}"></span>` +
          `<span class="av-donut-name">${esc(sl.label)}${sl.sub ? `<small>${esc(sl.sub)}</small>` : ""}</span>` +
          `<span class="av-donut-val">${esc(sl.text)}</span>` +
          `<span class="av-donut-pct">${pctStr}</span>` +
        `</button>`
      );
    })
    .join("");

  const bodyHtml = `<div class="av-donut-wrap">${svgHtml}<div class="av-donut-list">${sideList}</div></div>`;
  return wrapCard({ spec, theme, bodyHtml, renderOptions: opts, hasSvg: true });
}

function renderStackedShare(spec: VizSpec, theme: ResolvedTheme, opts?: RenderOptions): string {
  const W = opts?.width && opts.width > 0 ? Math.max(270, Math.min(760, Math.round(opts.width))) : opts?.compact ? 540 : 720;
  const narrow = W < 440;
  const maxLabelW = Math.min(
    narrow ? Math.round(W * 0.36) : 210,
    Math.max(narrow ? 68 : 96, ...spec.rows.map((r) => Math.max(estimateTextWidth(r.label, 12.5), estimateTextWidth(r.sub, 10.5)) + 16))
  );
  const padL = maxLabelW;
  const padR = narrow ? 10 : 16;
  const padT = 8;
  const padB = 10;
  const plotW = Math.max(120, W - padL - padR);
  const barH = 26;
  const rowGap = 14;
  const H = padT + spec.rows.length * (barH + rowGap) - rowGap + padB;

  const svg: string[] = [];
  svg.push(
    `<svg class="av-svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${escAttr(spec.title || "Stacked composition chart")}">`
  );

  spec.rows.forEach((row, rIdx) => {
    const y = padT + rIdx * (barH + rowGap);
    const midY = y + barH / 2;
    const total = row.cells.reduce((acc, c) => acc + Math.max(0, c.value ?? 0), 0);

    if (row.sub) {
      svg.push(`<text class="av-cat" x="${padL - 12}" y="${(midY - 2).toFixed(1)}" text-anchor="end">${esc(row.label)}</text>`);
      svg.push(`<text class="av-cat-sub" x="${padL - 12}" y="${(midY + 11).toFixed(1)}" text-anchor="end">${esc(row.sub)}</text>`);
    } else {
      svg.push(`<text class="av-cat" x="${padL - 12}" y="${(midY + 4).toFixed(1)}" text-anchor="end">${esc(row.label)}</text>`);
    }

    if (total <= 0) return;

    let accX = padL;
    row.cells.forEach((cell, sIdx) => {
      const val = Math.max(0, cell.value ?? 0);
      if (val <= 0) return;
      const share = val / total;
      const rawW = share * plotW;
      const bw = Math.max(2, rawW - 2);
      const pctStr = `${(share * 100).toFixed(1)}%`;
      const tip = `${row.label} · ${spec.headers[sIdx]}: ${cell.text} (${pctStr})`;

      svg.push(
        `<rect class="av-bar" data-series-idx="${sIdx}" data-tip="${escAttr(tip)}" x="${accX.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${barH}" rx="6" fill="${seriesColorVar(sIdx)}"/>`
      );

      const insideLabel = cell.text;
      if (bw >= estimateTextWidth(insideLabel, 11, true) + 12) {
        svg.push(
          `<text class="av-inbar" data-series-idx="${sIdx}" x="${(accX + bw / 2).toFixed(1)}" y="${(midY + 3.8).toFixed(1)}" text-anchor="middle" fill="${seriesInkVar(sIdx)}">${esc(insideLabel)}</text>`
        );
      }
      accX += rawW;
    });
  });

  svg.push(`</svg>`);
  const legendHtml = renderLegend(spec.headers, spec.highlight);
  return wrapCard({ spec, theme, bodyHtml: svg.join(""), legendHtml, renderOptions: opts, hasSvg: true });
}

export function renderDonutOrStack(spec: VizSpec, theme: ResolvedTheme, opts?: RenderOptions): string {
  return spec.type === "stack" ? renderStackedShare(spec, theme, opts) : renderDonutChart(spec, theme, opts);
}
