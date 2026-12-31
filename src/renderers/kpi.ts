import { esc } from "../format.js";
import type { RenderOptions, ResolvedTheme, VizSpec } from "../types.js";
import { nextId, wrapCard } from "./chrome.js";

function parseSparkline(raw: string): number[] {
  return String(raw || "")
    .split(/[\s,;]+/)
    .map((s) => Number.parseFloat(s.replace(/,/g, "")))
    .filter((n) => Number.isFinite(n));
}

/**
 * Fritsch-Carlson monotone cubic Hermite spline: smooth on gentle curves while
 * strictly bounded between neighboring points so spikey or step data never overshoots.
 */
function smoothPath(pts: Array<[number, number]>): string {
  const n = pts.length;
  if (n < 2) return "";
  if (n === 2) {
    return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)} L${pts[1][0].toFixed(1)},${pts[1][1].toFixed(1)}`;
  }

  const dx: number[] = [];
  const dy: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dxi = Math.max(1e-6, pts[i + 1][0] - pts[i][0]);
    const dyi = pts[i + 1][1] - pts[i][1];
    dx.push(dxi);
    dy.push(dyi);
    slope.push(dyi / dxi);
  }

  const m: number[] = new Array(n).fill(0);
  m[0] = slope[0];
  m[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slope[i - 1] * slope[i] <= 0) {
      m[i] = 0; // Local extremum or flat segment: zero tangent prevents overshoot
    } else {
      m[i] = (slope[i - 1] + slope[i]) / 2;
    }
  }

  // Clamp tangents to preserve monotonicity on steep spikes
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(slope[i]) < 1e-9) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / slope[i];
      const b = m[i + 1] / slope[i];
      const r = Math.hypot(a, b);
      if (r > 3) {
        const t = 3 / r;
        m[i] = t * a * slope[i];
        m[i + 1] = t * b * slope[i];
      }
    }
  }

  const d = [`M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`];
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    const cp1x = pts[i][0] + h;
    const cp1y = pts[i][1] + m[i] * h;
    const cp2x = pts[i + 1][0] - h;
    const cp2y = pts[i + 1][1] - m[i + 1] * h;
    d.push(
      `C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`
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
  const isFlat = Math.abs(max - min) < 1e-9;
  const span = Math.max(1e-9, max - min);
  const pts: Array<[number, number]> = values.map((v, i) => {
    const x = (i / (values.length - 1)) * (w - padR);
    const y = isFlat ? h * 0.55 : h - padB - ((v - min) / span) * (h - padT - padB);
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

const HIGHER_BETTER_RE =
  /\b(savings?|revenue|arr|mrr|margin|profit|cash|runway|budget|capacity|free|remaining|speedup|throughput|tok\/s|qps|fps|accuracy|score|uptime|retention|nrr|nps|conversion|growth|hit\s*rate|battery)\b/i;

const LOWER_BETTER_RE =
  /\b(latency|ttft|first\s*token|p[59][059]|response\s*time|load\s*time|duration|delay|overhead|memory|ram|vram|footprint|size|disk|storage|bundle|cost|spend|burn|expense|price|bill|churn|errors?|failures?|bugs?|defects?|crash(?:es)?|timeouts?|loss|leaks?|mttr|downtime|incidents?|debt|risk|power|watts?|energy)\b/i;

function deltaDirection(raw: string): 1 | -1 | 0 {
  const s = raw.trim();
  if (!s) return 0;
  const num = Number.parseFloat(s.replace(/[^0-9eE.+-]+/g, ""));
  if (Number.isFinite(num) && Math.abs(num) < 1e-12) return 0;
  if (s.startsWith("+") || /^up\b/i.test(s) || /^▲/.test(s)) return 1;
  if (s.startsWith("-") || /^down\b/i.test(s) || /^▼/.test(s) || /^\(/.test(s)) return -1;
  return 0;
}

function deltaTone(raw: string, label = "", polarityHint = ""): "positive" | "negative" | "neutral" {
  const hint = polarityHint.trim().toLowerCase();
  if (hint === "positive" || hint === "good" || hint === "ok") return "positive";
  if (hint === "negative" || hint === "bad" || hint === "worse") return "negative";
  if (hint === "neutral" || hint === "none" || hint === "flat") return "neutral";

  const dir = deltaDirection(raw);
  if (dir === 0) return "neutral";

  let invert = false;
  if (/^(?:lower|down|min|less|invert|lower[_ -]?is[_ -]?better)$/.test(hint)) {
    invert = true;
  } else if (/^(?:higher|up|max|more|higher[_ -]?is[_ -]?better)$/.test(hint)) {
    invert = false;
  } else if (!HIGHER_BETTER_RE.test(label) && (LOWER_BETTER_RE.test(label) || /\d\s*(?:ms|us|µs|ns)\b/i.test(raw))) {
    invert = true;
  }

  const effective = invert ? -dir : dir;
  return effective > 0 ? "positive" : "negative";
}

function isPlaceholderText(raw: string): boolean {
  const s = raw.trim();
  return !s || /^(-|\u2014|\u2013|n\/a|na|none|null)$/i.test(s);
}

export function renderKpi(spec: VizSpec, theme: ResolvedTheme, opts?: RenderOptions): string {
  const lowerHeaders = spec.headers.map((h) => h.toLowerCase());
  const deltaIdx = lowerHeaders.findIndex((h) => /delta|change|diff|trend|vs\b/.test(h));
  const sparkIdx = lowerHeaders.findIndex((h) => /spark|history|series/.test(h));
  const noteIdx = lowerHeaders.findIndex((h) => /note|detail|sub|context/.test(h));
  const polarityIdx = lowerHeaders.findIndex((h) => /polarity|better|good|direction|tone/.test(h));
  const valueIdx = 0;

  const cols = spec.columns || Math.min(4, Math.max(1, spec.rows.length));
  const tiles = spec.rows
    .map((row) => {
      const valCell = row.cells[valueIdx];
      const rawDelta = deltaIdx >= 0 ? row.cells[deltaIdx]?.text || "" : row.cells[1]?.text || "";
      const deltaText = isPlaceholderText(rawDelta) ? "" : rawDelta.trim();
      const sparkRaw = sparkIdx >= 0 ? row.cells[sparkIdx]?.text || "" : "";
      const sparkVals = sparkRaw ? parseSparkline(sparkRaw) : [];
      const rawSub = noteIdx >= 0 ? row.cells[noteIdx]?.text || "" : row.sub;
      const extraSub = isPlaceholderText(rawSub) ? "" : rawSub.trim();
      const polarityHint = polarityIdx >= 0 ? row.cells[polarityIdx]?.text || "" : "";
      const tone = deltaTone(deltaText, row.label, polarityHint);

      // Avoid treating a sparkline or polarity column as delta if user only had 2 cols
      const showDelta = deltaText && (deltaIdx >= 0 || (sparkIdx !== 1 && polarityIdx !== 1)) && !sparkRaw;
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
