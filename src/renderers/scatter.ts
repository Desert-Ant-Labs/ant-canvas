import { buildAxis, esc, escAttr } from "../format.js";
import { estimateTextWidth, paretoFrontier, placeScatterLabels } from "../layout.js";
import type { RenderOptions, ResolvedTheme, VizSpec } from "../types.js";
import { renderLegend, seriesColorVar, wrapCard } from "./chrome.js";

interface ScatterPoint {
  id: number;
  label: string;
  x: number;
  y: number;
  xText: string;
  yText: string;
  group: string;
  groupIdx: number;
  px: number;
  py: number;
}

export function renderScatter(spec: VizSpec, theme: ResolvedTheme, opts?: RenderOptions): string {
  const hasGroup = spec.headers.length >= 3;
  const groupOrder: string[] = [];
  const rawPts: Array<Omit<ScatterPoint, "px" | "py">> = [];

  spec.rows.forEach((row, idx) => {
    const cx = row.cells[0];
    const cy = row.cells[1];
    if (!cx || !cy || cx.value === null || cy.value === null) return;
    const grp = hasGroup ? row.cells[2]?.text || "Other" : spec.headers[1] || "Series";
    let gIdx = groupOrder.indexOf(grp);
    if (gIdx < 0) {
      gIdx = groupOrder.length;
      groupOrder.push(grp);
    }
    rawPts.push({
      id: idx,
      label: row.label,
      x: cx.value,
      y: cy.value,
      xText: cx.text,
      yText: cy.text,
      group: grp,
      groupIdx: gIdx,
    });
  });

  const xValues = rawPts.map((p) => p.x);
  const yValues = rawPts.map((p) => p.y);
  const xUnit = spec.xunit || (rawPts.every((p) => p.xText.endsWith("%")) ? "%" : "");
  const yUnit = spec.unit || (rawPts.every((p) => p.yText.endsWith("%")) ? "%" : "");

  const xAxis = buildAxis({
    values: xValues,
    log: spec.xscale === "log",
    unit: xUnit,
    tickCount: 5,
    includeZero: false,
  });
  const yAxis = buildAxis({
    values: yValues,
    min: spec.min,
    max: spec.max,
    log: spec.scale === "log",
    unit: yUnit,
    tickCount: 4,
    includeZero: false,
  });

  const W = opts?.width && opts.width > 0 ? Math.max(280, Math.min(760, Math.round(opts.width))) : opts?.compact ? 540 : 740;
  const narrow = W < 440;
  const yTickW = Math.max(42, ...yAxis.ticks.map((t) => estimateTextWidth(t.label, 11, true) + 12));
  const padL = yTickW + (spec.yLabel ? 16 : 0);
  const padR = narrow ? 16 : 26;
  const padT = 22;
  const padB = spec.xLabel ? 50 : 34;
  const plotW = Math.max(150, W - padL - padR);
  const plotH = narrow ? 230 : 310;
  const H = padT + plotH + padB;

  // Pad interior 4% so dots at min/max don't sit half-clipped on frame borders
  const xPx = (v: number) => padL + (0.04 + xAxis.at(v) * 0.92) * plotW;
  const yPx = (v: number) => padT + (1 - (0.05 + yAxis.at(v) * 0.90)) * plotH;

  const points: ScatterPoint[] = rawPts.map((p) => ({
    ...p,
    px: xPx(p.x),
    py: yPx(p.y),
  }));

  const frontierPts = spec.frontier ? paretoFrontier(points, spec.frontier) : [];
  const frontierIds = new Set(frontierPts.map((p) => p.id));
  const hl = spec.highlight ? spec.highlight.toLowerCase() : "";
  const hasSubsetHighlight =
    !hasGroup && hl.length > 0 && points.some((p) => p.label.toLowerCase().includes(hl)) && !points.every((p) => p.label.toLowerCase().includes(hl));
  const hasSubsetFrontier = !hasGroup && frontierIds.size > 0 && frontierIds.size < points.length;

  const colorIdxFor = (pt: ScatterPoint): number => {
    if (hasGroup) return pt.groupIdx;
    if (hasSubsetHighlight) return pt.label.toLowerCase().includes(hl) ? 0 : 3;
    if (hasSubsetFrontier) return frontierIds.has(pt.id) ? 0 : 3;
    return 0;
  };

  const placed = placeScatterLabels(
    points.map((p) => ({
      id: p.id,
      px: p.px,
      py: p.py,
      text: p.label,
      priority: (frontierIds.has(p.id) ? 10 : 0) + (p.groupIdx === 0 ? 5 : 0),
    })),
    { x: padL + 2, y: padT + 2, w: plotW - 4, h: plotH - 4 },
    11.5
  );

  const svg: string[] = [];
  svg.push(
    `<svg class="av-svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${escAttr(spec.title || "Scatter plot")}">`
  );

  // Subtle frame & hairline grid
  svg.push(
    `<rect class="av-plot-frame" x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" rx="4" fill="none"/>`
  );
  for (const t of xAxis.ticks) {
    const gx = xPx(t.value);
    svg.push(`<line class="av-grid" x1="${gx.toFixed(1)}" y1="${padT}" x2="${gx.toFixed(1)}" y2="${padT + plotH}"/>`);
    svg.push(`<text class="av-tick" x="${gx.toFixed(1)}" y="${(padT + plotH + 18).toFixed(1)}" text-anchor="middle">${esc(t.label)}</text>`);
  }
  for (const t of yAxis.ticks) {
    const gy = yPx(t.value);
    svg.push(`<line class="av-grid" x1="${padL}" y1="${gy.toFixed(1)}" x2="${padL + plotW}" y2="${gy.toFixed(1)}"/>`);
    svg.push(`<text class="av-tick" x="${padL - 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end">${esc(t.label)}</text>`);
  }

  // Axis titles
  if (spec.xLabel) {
    svg.push(
      `<text class="av-axis-title" x="${(padL + plotW / 2).toFixed(1)}" y="${(H - 6).toFixed(1)}" text-anchor="middle">${esc(spec.xLabel)}</text>`
    );
  }
  if (spec.yLabel) {
    svg.push(
      `<text class="av-axis-title" transform="rotate(-90)" x="${-(padT + plotH / 2).toFixed(1)}" y="13" text-anchor="middle">${esc(spec.yLabel)}</text>`
    );
  }

  // Pareto frontier curve
  if (frontierPts.length >= 2) {
    const fd = frontierPts.map((p, i) => `${i === 0 ? "M" : "L"}${p.px.toFixed(1)},${p.py.toFixed(1)}`).join(" ");
    svg.push(`<path class="av-frontier" d="${fd}" fill="none"/>`);
  }

  // Leader lines for nudged labels
  for (const pt of points) {
    const pl = placed.get(pt.id);
    if (!pl || !pl.nudged) continue;
    const lx = pl.anchor === "start" ? pl.box.x - 2 : pl.anchor === "end" ? pl.box.x + pl.box.w + 2 : pl.box.x + pl.box.w / 2;
    const ly = pl.box.y + pl.box.h / 2;
    svg.push(
      `<line class="av-leader" data-series-idx="${pt.groupIdx}" x1="${pt.px.toFixed(1)}" y1="${pt.py.toFixed(1)}" x2="${lx.toFixed(1)}" y2="${ly.toFixed(1)}"/>`
    );
  }

  // Points
  for (const pt of points) {
    const cIdx = colorIdxFor(pt);
    const isFront = frontierIds.has(pt.id);
    const isEmphasis = hasGroup ? (isFront || pt.groupIdx === 0) : (cIdx === 0);
    const r = isEmphasis ? 5.5 : 4.5;
    const tip = `${pt.label} (${pt.group}) · ${spec.headers[0]}: ${pt.xText}, ${spec.headers[1]}: ${pt.yText}`;
    svg.push(
      `<circle class="av-scatter-dot${isFront ? " is-frontier" : ""}" data-series-idx="${cIdx}" data-tip="${escAttr(tip)}" cx="${pt.px.toFixed(1)}" cy="${pt.py.toFixed(1)}" r="${r}" fill="${seriesColorVar(cIdx)}"/>`
    );
  }

  // Collision-free labels
  for (const pt of points) {
    const pl = placed.get(pt.id);
    if (!pl) continue;
    const cIdx = colorIdxFor(pt);
    const isBold = hasGroup ? (frontierIds.has(pt.id) || pt.groupIdx === 0) : (cIdx === 0 && (hasSubsetFrontier || hasSubsetHighlight));
    svg.push(
      `<text class="av-scatter-label${isBold ? " is-strong" : ""}" data-series-idx="${cIdx}" x="${pl.x.toFixed(1)}" y="${pl.y.toFixed(1)}" text-anchor="${pl.anchor}">${esc(pt.label)}</text>`
    );
  }

  svg.push(`</svg>`);
  const legendHtml = hasGroup && groupOrder.length > 1 ? renderLegend(groupOrder, spec.highlight) : "";
  return wrapCard({ spec, theme, bodyHtml: svg.join(""), legendHtml, renderOptions: opts, hasSvg: true });
}
