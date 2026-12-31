import { buildAxis, esc, escAttr, formatCompactNumber } from "../format.js";
import { estimateTextWidth, resolveVerticalLabels } from "../layout.js";
import type { RenderOptions, ResolvedTheme, VizSpec } from "../types.js";
import { nextId, renderLegend, seriesColorVar, wrapCard } from "./chrome.js";

function catmullRomPath(pts: Array<[number, number]>): string {
  if (pts.length < 2) return "";
  if (pts.length === 2) return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)} L${pts[1][0].toFixed(1)},${pts[1][1].toFixed(1)}`;
  const d = [`M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
    d.push(
      `C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`
    );
  }
  return d.join(" ");
}

function polylinePath(pts: Array<[number, number]>): string {
  return pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
}

export function renderLineOrArea(rawSpec: VizSpec, theme: ResolvedTheme, opts?: RenderOptions): string {
  // Small-model auto-fix: transpose single-row horizontal time series
  // (e.g. `| Metric | Q1 | Q2 | Q3 | Q4 |` / `| Revenue | 621 | 706 | 774 | 937 |`)
  // into a proper multi-point series along the X axis.
  const spec: VizSpec =
    rawSpec.rows.length === 1 && rawSpec.headers.length >= 2
      ? {
          ...rawSpec,
          rowHeader: rawSpec.rowHeader || "Period",
          headers: [rawSpec.rows[0].label || "Value"],
          rows: rawSpec.headers.map((h, idx) => ({
            label: h,
            sub: "",
            cells: [
              rawSpec.rows[0].cells[idx] || {
                raw: "",
                text: "",
                value: null,
                prefix: "",
                suffix: "",
                isPercent: false,
                isCurrency: false,
                bold: false,
                dateMs: null,
              },
            ],
          })),
        }
      : rawSpec;

  const isArea = spec.type === "area";
  const nSeries = spec.headers.length;
  const nRows = spec.rows.length;
  const prefixes = new Set(
    spec.rows.flatMap((r) => r.cells.filter((c) => c.value !== null && c.isCurrency).map((c) => c.prefix))
  );
  const prefix = prefixes.size === 1 ? [...prefixes][0] : "";

  const values = spec.rows.flatMap((r) => r.cells.map((c) => c.value)).filter((v): v is number => v !== null);
  if (spec.target !== null) values.push(spec.target);

  const axis = buildAxis({
    values,
    min: spec.min,
    max: spec.max,
    log: spec.scale === "log",
    unit: spec.unit,
    prefix,
    tickCount: 4,
    includeZero: isArea || spec.min === 0,
  });

  const compact = Boolean(opts?.compact);
  const W = opts?.width && opts.width > 0 ? Math.max(270, Math.min(760, Math.round(opts.width))) : compact ? 540 : 720;
  const tickW = Math.max(38, ...axis.ticks.map((t) => estimateTextWidth(t.label, 11, true) + 10));
  const showDirectLabels = !compact && W >= 480 && nSeries <= 5 && nRows >= 2;
  const rightLabelW = showDirectLabels
    ? Math.min(168, Math.max(54, ...spec.headers.map((h) => estimateTextWidth(h, 11.5) + 22)))
    : 14;

  const padL = tickW;
  const padR = rightLabelW;
  const padT = 18;
  const padB = 34;
  const plotW = Math.max(220, W - padL - padR);
  const plotH = compact ? 210 : 240;
  const H = padT + plotH + padB;

  const xOf = (idx: number) => (nRows <= 1 ? padL + plotW / 2 : padL + (idx / (nRows - 1)) * plotW);
  const yOf = (v: number) => padT + (1 - axis.at(v)) * plotH;
  const baseY = axis.min < 0 && axis.max > 0 ? yOf(0) : padT + plotH;

  const idBase = nextId(opts?.idPrefix || "av-line");
  const svg: string[] = [];
  svg.push(
    `<svg class="av-svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${escAttr(spec.title || "Line chart")}">`
  );

  if (isArea) {
    svg.push(`<defs>`);
    for (let s = 0; s < nSeries; s++) {
      svg.push(
        `<linearGradient id="${idBase}-g${s}" x1="0" y1="0" x2="0" y2="1">` +
          `<stop offset="0%" stop-color="${seriesColorVar(s)}" stop-opacity="0.16"/>` +
          `<stop offset="100%" stop-color="${seriesColorVar(s)}" stop-opacity="0.01"/>` +
        `</linearGradient>`
      );
    }
    svg.push(`</defs>`);
  }

  // Horizontal gridlines + Y ticks
  for (const t of axis.ticks) {
    const gy = padT + (1 - t.pos) * plotH;
    svg.push(
      `<line class="av-grid${t.isZero ? " is-zero" : ""}" x1="${padL}" y1="${gy.toFixed(1)}" x2="${padL + plotW}" y2="${gy.toFixed(1)}"/>`
    );
    svg.push(
      `<text class="av-tick" x="${padL - 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end">${esc(t.label)}</text>`
    );
  }

  // X-axis ticks (auto-decimate so labels never collide, including near the final tick)
  const maxXTicks = Math.max(2, Math.min(nRows, Math.floor(plotW / 72)));
  const step = Math.max(1, Math.ceil((nRows - 1) / Math.max(1, maxXTicks - 1)));
  const xTickIndices = new Set<number>();
  const lastIdx = nRows - 1;
  if (nRows > 0) xTickIndices.add(0);
  for (let i = 0; i < lastIdx; i += step) {
    if (i === 0 || lastIdx - i >= Math.ceil(step * 0.75)) xTickIndices.add(i);
  }
  if (nRows > 1) xTickIndices.add(lastIdx);
  for (const i of [...xTickIndices].sort((a, b) => a - b)) {
    const x = xOf(i);
    const anchor = i === 0 ? "start" : i === nRows - 1 ? "end" : "middle";
    svg.push(`<text class="av-tick" x="${x.toFixed(1)}" y="${(padT + plotH + 21).toFixed(1)}" text-anchor="${anchor}">${esc(spec.rows[i].label)}</text>`);
  }

  // Optional target line
  if (spec.target !== null) {
    const ty = yOf(spec.target);
    svg.push(
      `<line class="av-target-line" x1="${padL}" y1="${ty.toFixed(1)}" x2="${padL + plotW}" y2="${ty.toFixed(1)}"/>`
    );
    svg.push(
      `<text class="av-target-label" x="${(padL + 6).toFixed(1)}" y="${(ty - 6).toFixed(1)}" text-anchor="start">${esc(spec.targetLabel)}</text>`
    );
  }

  // Draw series paths & collect direct end-labels
  const endLabels: Array<{ id: number; y: number; text: string; valText: string }> = [];

  for (let s = 0; s < nSeries; s++) {
    // Split contiguous segments across null gaps cleanly
    const segments: Array<Array<{ x: number; y: number; rIdx: number; text: string; val: number }>> = [];
    let current: Array<{ x: number; y: number; rIdx: number; text: string; val: number }> = [];
    for (let i = 0; i < nRows; i++) {
      const c = spec.rows[i].cells[s];
      if (c && c.value !== null) {
        current.push({ x: xOf(i), y: yOf(c.value), rIdx: i, text: c.text, val: c.value });
      } else if (current.length > 0) {
        segments.push(current);
        current = [];
      }
    }
    if (current.length > 0) segments.push(current);

    for (const seg of segments) {
      const pts: Array<[number, number]> = seg.map((p) => [p.x, p.y]);
      const d = spec.smooth ? catmullRomPath(pts) : polylinePath(pts);
      if (isArea && seg.length >= 2) {
        const areaD = `${d} L${seg[seg.length - 1].x.toFixed(1)},${baseY.toFixed(1)} L${seg[0].x.toFixed(1)},${baseY.toFixed(1)} Z`;
        svg.push(`<path class="av-area" data-series-idx="${s}" d="${areaD}" fill="url(#${idBase}-g${s})"/>`);
      }
      if (seg.length >= 2) {
        svg.push(
          `<path class="av-line" data-series-idx="${s}" d="${d}" fill="none" stroke="${seriesColorVar(s)}" stroke-width="${s === 0 ? 2 : 1.75}" stroke-linecap="round" stroke-linejoin="round"/>`
        );
      }
      for (const p of seg) {
        const tip = nSeries > 1
          ? `${spec.rows[p.rIdx].label} · ${spec.headers[s]}: ${p.text}`
          : `${spec.rows[p.rIdx].label}: ${p.text}`;
        const r = spec.points ? 3 : 2;
        svg.push(
          `<circle class="av-dot${spec.points ? "" : " is-subtle"}" data-series-idx="${s}" data-tip="${escAttr(tip)}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}" fill="${seriesColorVar(s)}"/>`
        );
        // Larger invisible hover hit target for effortless mouse interaction
        svg.push(
          `<circle class="av-hit" data-series-idx="${s}" data-tip="${escAttr(tip)}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="10" fill="transparent"/>`
        );
      }
    }

    const lastSeg = segments[segments.length - 1];
    if (showDirectLabels && lastSeg && lastSeg.length > 0) {
      const lastPt = lastSeg[lastSeg.length - 1];
      const rawTxt = String(lastPt.text || "").trim();
      const looksUnrounded = /^-?\d+\.\d{3,}$/.test(rawTxt) || (/^-?\d{5,}(?:\.\d+)?$/.test(rawTxt));
      const cleanVal = looksUnrounded ? formatCompactNumber(lastPt.val, spec.unit, prefix) : rawTxt;
      endLabels.push({
        id: s,
        y: lastPt.y,
        text: nSeries === 1 ? cleanVal : spec.headers[s],
        valText: cleanVal,
      });
    }
  }

  // Collision-resolved direct end labels on the right edge
  if (showDirectLabels && endLabels.length > 0) {
    const resolved = resolveVerticalLabels(
      endLabels.map((e) => ({ id: e.id, y: e.y })),
      15,
      padT + 8,
      padT + plotH - 4
    );
    const maxEndChars = Math.max(10, Math.floor((padR - 14) / 6.4));
    for (const lbl of endLabels) {
      const ly = resolved.get(lbl.id) ?? lbl.y;
      const shown = lbl.text.length > maxEndChars ? lbl.text.slice(0, maxEndChars - 1).trimEnd() + "\u2026" : lbl.text;
      svg.push(
        `<text class="av-direct-label" data-series-idx="${lbl.id}" x="${(padL + plotW + 8).toFixed(1)}" y="${(ly + 3.5).toFixed(1)}" fill="${seriesColorVar(lbl.id)}">${esc(shown)}</text>`
      );
    }
  }

  svg.push(`</svg>`);
  const legendHtml = renderLegend(spec.headers, spec.highlight);
  return wrapCard({ spec, theme, bodyHtml: svg.join(""), legendHtml, renderOptions: opts, hasSvg: true });
}
