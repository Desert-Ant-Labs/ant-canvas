import { esc } from "../format.js";
import type { RenderOptions, ResolvedTheme, VizSpec } from "../types.js";
import { nextId, wrapCard } from "./chrome.js";

function parseSparkline(raw: string): number[] {
  return String(raw || "")
    .split(/[\s,;]+/)
    .map((s) => Number.parseFloat(s.replace(/,/g, "")))
    .filter((n) => Number.isFinite(n));
}

function smoothPath(pts: Array<[number, number]>): string {
  if (pts.length < 2) return "";
  if (pts.length === 2) {
    return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)} L${pts[1][0].toFixed(1)},${pts[1][1].toFixed(1)}`;
  }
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

function renderSparklineSvg(values: number[], tone: "positive" | "negative" | "neutral", idPrefix: string): string {
  if (values.length < 2) return "";
  const w = 240;
  const h = 54;
  const padT = 8;
  const padB = 6;
  const padR = 6;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1e-9, max - min);
  const pts: Array<[number, number]> = values.map((v, i) => {
    const x = (i / (values.length - 1)) * (w - padR);
    const y = h - padB - ((v - min) / span) * (h - padT - padB);
    return [x, y];
  });
  const d = smoothPath(pts);
  const last = pts[pts.length - 1];
  const area = `${d} L${last[0].toFixed(1)},${h} L0,${h} Z`;
  const stroke =
    tone === "positive" ? "var(--av-positive)" : tone === "negative" ? "var(--av-negative)" : "var(--av-accent)";
  const gradId = nextId(idPrefix);

  return (
    `<div class="av-kpi-spark-wrap" aria-hidden="true">` +
      `<svg class="av-kpi-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">` +
        `<defs>` +
          `<linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">` +
            `<stop offset="0%" stop-color="${stroke}" stop-opacity="0.24"/>` +
            `<stop offset="100%" stop-color="${stroke}" stop-opacity="0.01"/>` +
          `</linearGradient>` +
        `</defs>` +
        `<path d="${area}" fill="url(#${gradId})"/>` +
        `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="2.1" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>` +
      `</svg>` +
      `<span class="av-kpi-spark-dot is-${tone}" style="top:${((last[1] / h) * 100).toFixed(1)}%"></span>` +
    `</div>`
  );
}

function deltaTone(raw: string): "positive" | "negative" | "neutral" {
  const s = raw.trim();
  if (!s) return "neutral";
  if (s.startsWith("+") || /^up\b/i.test(s) || /^▲/.test(s)) return "positive";
  if (s.startsWith("-") || /^down\b/i.test(s) || /^▼/.test(s) || /^\(/.test(s)) return "negative";
  return "neutral";
}

export function renderKpi(spec: VizSpec, theme: ResolvedTheme, opts?: RenderOptions): string {
  const lowerHeaders = spec.headers.map((h) => h.toLowerCase());
  const deltaIdx = lowerHeaders.findIndex((h) => /delta|change|diff|trend|vs\b/.test(h));
  const sparkIdx = lowerHeaders.findIndex((h) => /spark|history|series/.test(h));
  const noteIdx = lowerHeaders.findIndex((h) => /note|detail|sub|context/.test(h));
  const valueIdx = 0;

  const cols = spec.columns || Math.min(4, Math.max(1, spec.rows.length));
  const tiles = spec.rows
    .map((row) => {
      const valCell = row.cells[valueIdx];
      const deltaText = deltaIdx >= 0 ? row.cells[deltaIdx]?.text || "" : row.cells[1]?.text || "";
      const sparkRaw = sparkIdx >= 0 ? row.cells[sparkIdx]?.text || "" : "";
      const sparkVals = sparkRaw ? parseSparkline(sparkRaw) : [];
      const extraSub = noteIdx >= 0 ? row.cells[noteIdx]?.text || "" : row.sub;
      const tone = deltaTone(deltaText);

      // Avoid treating a sparkline column as delta if user only had 2 cols (Value + Spark)
      const showDelta = deltaText && (deltaIdx >= 0 || sparkIdx !== 1) && !sparkRaw;
      const deltaBadge =
        (deltaIdx >= 0 && deltaText) || showDelta
          ? `<span class="av-kpi-delta is-${tone}">${esc(deltaText)}</span>`
          : "";

      const sparkHtml = sparkVals.length >= 2 ? renderSparklineSvg(sparkVals, tone, opts?.idPrefix || "av-sp") : "";
      const hasSparkCls = sparkHtml ? " has-spark" : "";

      return (
        `<div class="av-kpi-tile${hasSparkCls}">` +
          `<div class="av-kpi-copy">` +
            `<div class="av-kpi-label">${esc(row.label)}</div>` +
            `<div class="av-kpi-mid">` +
              `<div class="av-kpi-val">${esc(valCell?.text || "")}</div>` +
              deltaBadge +
            `</div>` +
            (extraSub ? `<div class="av-kpi-sub">${esc(extraSub)}</div>` : "") +
          `</div>` +
          sparkHtml +
        `</div>`
      );
    })
    .join("");

  const bodyHtml = `<div class="av-kpi-grid" style="--av-kpi-cols:${cols}">${tiles}</div>`;
  return wrapCard({ spec, theme, bodyHtml, renderOptions: opts, hasSvg: false });
}
