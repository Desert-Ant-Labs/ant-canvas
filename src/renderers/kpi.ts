import { esc } from "../format.js";
import type { RenderOptions, ResolvedTheme, VizSpec } from "../types.js";
import { wrapCard } from "./chrome.js";

function parseSparkline(raw: string): number[] {
  return String(raw || "")
    .split(/[\s,;]+/)
    .map((s) => Number.parseFloat(s.replace(/,/g, "")))
    .filter((n) => Number.isFinite(n));
}

function renderSparklineSvg(values: number[], tone: "positive" | "negative" | "neutral"): string {
  if (values.length < 2) return "";
  const w = 96;
  const h = 28;
  const pad = 3;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1e-9, max - min);
  const pts = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v - min) / span) * (h - pad * 2);
    return [x, y] as const;
  });
  const d = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${d} L${pts[pts.length - 1][0].toFixed(1)},${h} L${pts[0][0].toFixed(1)},${h} Z`;
  const stroke =
    tone === "positive" ? "var(--av-positive)" : tone === "negative" ? "var(--av-negative)" : "var(--av-accent)";
  const last = pts[pts.length - 1];
  return (
    `<svg class="av-kpi-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">` +
      `<path d="${area}" fill="${stroke}" fill-opacity="0.12"/>` +
      `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="2.5" fill="${stroke}"/>` +
    `</svg>`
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

      const sparkHtml = sparkVals.length >= 2 ? renderSparklineSvg(sparkVals, tone) : "";

      return (
        `<div class="av-kpi-tile">` +
          `<div class="av-kpi-label">${esc(row.label)}</div>` +
          `<div class="av-kpi-mid">` +
            `<div class="av-kpi-val">${esc(valCell?.text || "")}</div>` +
            sparkHtml +
          `</div>` +
          (deltaBadge || extraSub
            ? `<div class="av-kpi-foot">` +
                deltaBadge +
                (extraSub ? `<span class="av-kpi-sub">${esc(extraSub)}</span>` : "") +
              `</div>`
            : "") +
        `</div>`
      );
    })
    .join("");

  const bodyHtml = `<div class="av-kpi-grid" style="--av-kpi-cols:${cols}">${tiles}</div>`;
  return wrapCard({ spec, theme, bodyHtml, renderOptions: opts, hasSvg: false });
}
