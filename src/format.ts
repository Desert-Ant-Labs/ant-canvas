/**
 * Formatting, numeric parsing, tick calculation, and safe HTML/SVG/CSV escaping.
 * Zero external dependencies.
 */

const ESC_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function esc(input: unknown): string {
  return String(input ?? "").replace(/[&<>"']/g, (ch) => ESC_MAP[ch] || ch);
}

export function escAttr(input: unknown): string {
  return esc(input).replace(/\n/g, "&#10;");
}

export function slugify(text: string): string {
  return (
    String(text || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "chart"
  );
}

/**
 * Turn raw snake_case CSV column headers (e.g. `Self_Hosted_GPU_USD`, `Pass_Rate_Pct`,
 * `root_cause`) into clean human-readable labels while leaving ordinary prose, paths,
 * filenames, and parenthesized strings untouched.
 */
export function humanizeLabel(raw: string): string {
  const s = String(raw ?? "").trim();
  if (!s || !s.includes("_") || /\s/.test(s) || s.startsWith("_") || /[\/\\().]/.test(s)) {
    return s;
  }
  const parts = s.split("_").filter(Boolean);
  if (parts.length < 2) return s;
  return parts
    .map((part, idx) => {
      if (idx === parts.length - 1 && /^pct$/i.test(part)) return "%";
      if (/^[a-z]+$/.test(part)) return part[0].toUpperCase() + part.slice(1);
      return part;
    })
    .join(" ");
}

export interface NumericParse {
  value: number | null;
  prefix: string;
  suffix: string;
  isPercent: boolean;
  isCurrency: boolean;
}

const CURRENCY_RE = /^[€$£¥₹₩CHF\s]+/i;

/**
 * Forgiving numeric parser for real-world tables and LLM outputs:
 * Handles "$15,559.19", "€1.42M", "-12.5%", "+8.3pp", "26.6s", "5.1GB", "(42.1)", "n/a", "-".
 */
export function parseNumericCell(raw: string): NumericParse {
  const s = String(raw ?? "").trim();
  if (!s || /^(-|\u2014|\u2013|n\/a|na|null|none|\?)$/i.test(s)) {
    return { value: null, prefix: "", suffix: "", isPercent: false, isCurrency: false };
  }

  // Accounting negative "(1,234.50)" or "($1,234.50)"
  let accountingNeg = false;
  let work = s;
  if (/^\([^()]+\)$/.test(work)) {
    accountingNeg = true;
    work = work.slice(1, -1).trim();
  }

  // Match optional prefix (currency/text), signed number, optional suffix (%, K/M/B, unit)
  const m = work.match(
    /^([^\d+\-.]*?)([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?:\s*([a-zA-Z%°µμ/²³]+(?:\s*\/\s*[a-zA-Z]+)?))?(.*)$/
  );
  if (!m) {
    return { value: null, prefix: "", suffix: "", isPercent: false, isCurrency: false };
  }

  const prefix = (m[1] || "").trim();
  const numStr = m[2].replace(/,/g, "");
  let val = Number.parseFloat(numStr);
  if (!Number.isFinite(val)) {
    return { value: null, prefix: "", suffix: "", isPercent: false, isCurrency: false };
  }
  if (accountingNeg && val > 0) val = -val;

  const suffix = ((m[3] || "") + (m[4] || "")).trim();
  const isPercent = suffix === "%" || suffix.startsWith("%");
  const isCurrency = CURRENCY_RE.test(prefix) && /[€$£¥₹₩]/.test(prefix);

  // Magnitude multiplier only when suffix is standalone K/M/B/T (not "ms", "MB", "kB", "GB")
  if (/^[Kk]$/.test(suffix)) val *= 1e3;
  else if (/^[Mm]$/.test(suffix)) val *= 1e6;
  else if (/^[Bb]$/.test(suffix)) val *= 1e9;
  else if (/^[Tt]$/.test(suffix)) val *= 1e12;

  return { value: val, prefix, suffix, isPercent, isCurrency };
}

/** Parse ISO or common date strings (YYYY-MM-DD, YYYY-MM, Q1 2026, Jan 2026) for sorting. */
export function parseDateMs(raw: string): number | null {
  const s = String(raw ?? "").trim();
  if (/^\d{4}-\d{2}(-\d{2})?$/.test(s)) {
    const t = Date.parse(s.length === 7 ? `${s}-01` : s);
    return Number.isFinite(t) ? t : null;
  }
  const qm = s.match(/^Q([1-4])\s+(\d{4})$/i);
  if (qm) {
    return Date.UTC(Number(qm[2]), (Number(qm[1]) - 1) * 3, 1);
  }
  if (/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}$/i.test(s)) {
    const t = Date.parse(`1 ${s}`);
    return Number.isFinite(t) ? t : null;
  }
  return null;
}

export function cleanFloat(n: number): number {
  return Number(n.toFixed(6));
}

export interface AxisScale {
  min: number;
  max: number;
  ticks: Array<{ value: number; pos: number; label: string; isZero: boolean }>;
  at: (v: number) => number;
}

const CURRENCY_UNIT_PREFIX: Record<string, string> = {
  eur: "\u20ac",
  usd: "$",
  gbp: "\u00a3",
  jpy: "\u00a5",
  "$": "$",
  "\u20ac": "\u20ac",
  "\u00a3": "\u00a3",
  "\u00a5": "\u00a5",
};

/** Normalize compound units such as "K EUR", "EUR K", "M USD", "€K", or "EUR" into clean prefix + suffix. */
export function normalizeUnitSpec(unit = "", prefix = ""): { prefix: string; unit: string } {
  let effPrefix = prefix.trim();
  let effUnit = unit.trim();
  if (!effUnit) return { prefix: effPrefix, unit: "" };

  const low = effUnit.toLowerCase();
  if (!effPrefix && CURRENCY_UNIT_PREFIX[low]) {
    return { prefix: CURRENCY_UNIT_PREFIX[low], unit: "" };
  }

  // Match "K EUR", "M USD", "B GBP" or "EUR K", "USD M"
  const magCur = effUnit.match(/^([KMBT])\s+(EUR|USD|GBP|JPY)$/i);
  if (magCur) {
    return {
      prefix: effPrefix || CURRENCY_UNIT_PREFIX[magCur[2].toLowerCase()] || "",
      unit: magCur[1].toUpperCase(),
    };
  }
  const curMag = effUnit.match(/^(EUR|USD|GBP|JPY)\s*([KMBT])$/i);
  if (curMag) {
    return {
      prefix: effPrefix || CURRENCY_UNIT_PREFIX[curMag[1].toLowerCase()] || "",
      unit: curMag[2].toUpperCase(),
    };
  }
  const symMag = effUnit.match(/^([€$£¥])\s*([KMBT])$/i);
  if (symMag) {
    return {
      prefix: effPrefix || symMag[1],
      unit: symMag[2].toUpperCase(),
    };
  }
  return { prefix: effPrefix, unit: effUnit };
}

export function formatTickValue(v: number, unit = "", prefix = ""): string {
  const norm = normalizeUnitSpec(unit, prefix);
  const effPrefix = norm.prefix;
  const effUnit = norm.unit;
  const abs = Math.abs(v);
  const isMagUnit = /^[kmbt%]$/i.test(effUnit.trim());
  let num: string;
  if (abs === 0) {
    num = "0";
  } else if (abs >= 1e9 && !isMagUnit) {
    num = `${trimZeros((v / 1e9).toFixed(abs >= 1e10 ? 0 : 1))}B`;
  } else if (abs >= 1e6 && !isMagUnit) {
    num = `${trimZeros((v / 1e6).toFixed(abs >= 1e7 ? 0 : 1))}M`;
  } else if (abs >= 1e4 && !isMagUnit) {
    num = `${trimZeros((v / 1e3).toFixed(abs >= 1e5 ? 0 : 1))}K`;
  } else if (Number.isInteger(cleanFloat(v))) {
    num = Math.round(v).toLocaleString("en-US");
  } else {
    num = trimZeros(v.toFixed(abs < 1 ? 2 : 1));
  }
  const sign = v < 0 && effPrefix ? "-" : "";
  const unsignedNum = v < 0 && effPrefix ? num.replace(/^-/, "") : num;
  const unitSep = effUnit && /^[a-zA-Z]{3,}$/.test(effUnit) ? " " : "";
  const showUnit = abs === 0 && isMagUnit && effPrefix ? "" : effUnit;
  return `${sign}${effPrefix}${unsignedNum}${showUnit ? unitSep + showUnit : ""}`;
}

export function trimZeros(s: string): string {
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
}

export function formatCompactNumber(v: number, unit = "", prefix = ""): string {
  if (!Number.isFinite(v)) return "";
  return formatTickValue(v, unit, prefix);
}

/**
 * Compute clean human-readable axis ticks for linear or log scales, supporting
 * positive, negative, and mixed ranges plus explicit min/max overrides.
 */
export function buildAxis(opts: {
  values: number[];
  min?: number | null;
  max?: number | null;
  log?: boolean;
  unit?: string;
  prefix?: string;
  tickCount?: number;
  includeZero?: boolean;
}): AxisScale {
  const unit = opts.unit || "";
  const prefix = opts.prefix || "";
  const desired = Math.max(2, opts.tickCount ?? 4);
  const valid = opts.values.filter((v) => Number.isFinite(v));

  if (valid.length === 0) {
    return {
      min: 0,
      max: 1,
      ticks: [
        { value: 0, pos: 0, label: formatTickValue(0, unit, prefix), isZero: true },
        { value: 1, pos: 1, label: formatTickValue(1, unit, prefix), isZero: false },
      ],
      at: () => 0,
    };
  }

  if (opts.log) {
    const pos = valid.filter((v) => v > 0);
    const minPos = pos.length ? Math.min(...pos) : 1;
    const maxPos = pos.length ? Math.max(...pos) : 10;
    const loExp = Math.floor(Math.log10(opts.min && opts.min > 0 ? opts.min : minPos));
    const hiVal = opts.max && opts.max > 0 ? opts.max : maxPos;
    const hiExp = Math.max(loExp + 1, Math.ceil(Math.log10(hiVal * 1.05)));
    const ticks: AxisScale["ticks"] = [];
    for (let e = loExp; e <= hiExp; e++) {
      const tv = 10 ** e;
      ticks.push({
        value: tv,
        pos: (e - loExp) / (hiExp - loExp),
        label: formatTickValue(tv, unit, prefix),
        isZero: false,
      });
    }
    return {
      min: 10 ** loExp,
      max: 10 ** hiExp,
      ticks,
      at: (v: number) => {
        if (v <= 0) return 0;
        return Math.max(0, Math.min(1, (Math.log10(v) - loExp) / (hiExp - loExp)));
      },
    };
  }

  let dataMin = Math.min(...valid);
  let dataMax = Math.max(...valid);
  if (opts.includeZero !== false) {
    dataMin = Math.min(0, dataMin);
    dataMax = Math.max(0, dataMax);
  }
  if (opts.min !== null && opts.min !== undefined) dataMin = opts.min;
  if (opts.max !== null && opts.max !== undefined) dataMax = opts.max;

  if (Math.abs(dataMax - dataMin) < 1e-9) {
    if (dataMax === 0) {
      dataMax = 1;
    } else if (dataMax > 0) {
      dataMin = 0;
      dataMax = dataMax * 1.2;
    } else {
      dataMin = dataMin * 1.2;
      dataMax = 0;
    }
  }

  // Exact nice divisions when user explicitly pinned min/max (e.g. 0..100%)
  const span = dataMax - dataMin;
  const rawStep = span / desired;
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  const candidates = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  let step = candidates[candidates.length - 1] * mag;

  if (opts.max !== null && opts.max !== undefined && opts.min === null) {
    const exact = [5, 4, 3, 2].map((k) => span / k).find((st) => {
      const m = 10 ** Math.floor(Math.log10(st));
      return [1, 2, 2.5, 5].some((c) => Math.abs(st / m - c) < 1e-6);
    });
    if (exact) {
      step = exact;
    } else {
      for (const c of candidates) {
        if (c * mag >= rawStep * 0.95) {
          step = c * mag;
          break;
        }
      }
    }
  } else {
    for (const c of candidates) {
      if (c * mag >= rawStep) {
        step = c * mag;
        break;
      }
    }
  }

  const lo = opts.min !== null && opts.min !== undefined ? opts.min : cleanFloat(Math.floor(dataMin / step) * step);
  let hi = opts.max !== null && opts.max !== undefined ? opts.max : cleanFloat(Math.ceil((dataMax * (dataMax > 0 ? 1.03 : 1)) / step) * step);
  if (opts.max == null && unit === "%" && dataMax <= 100 && dataMax > 0 && hi > 100) {
    hi = 100;
  }
  const totalSpan = Math.max(1e-9, hi - lo);

  const ticks: AxisScale["ticks"] = [];
  const startIdx = Math.ceil((lo - 1e-9) / step);
  const endIdx = Math.floor((hi + 1e-9) / step);
  const maxLoop = Math.min(endIdx, startIdx + 12);
  for (let idx = startIdx; idx <= maxLoop; idx++) {
    const tv = cleanFloat(idx * step);
    const pos = (tv - lo) / totalSpan;
    if (pos < -0.001 || pos > 1.001) continue;
    ticks.push({
      value: tv,
      pos: Math.max(0, Math.min(1, pos)),
      label: formatTickValue(tv, unit, prefix),
      isZero: Math.abs(tv) < 1e-9,
    });
  }
  if (ticks.length < 2) {
    ticks.push(
      { value: lo, pos: 0, label: formatTickValue(lo, unit, prefix), isZero: Math.abs(lo) < 1e-9 },
      { value: hi, pos: 1, label: formatTickValue(hi, unit, prefix), isZero: Math.abs(hi) < 1e-9 }
    );
  }

  return {
    min: lo,
    max: hi,
    ticks,
    at: (v: number) => Math.max(0, Math.min(1, (v - lo) / totalSpan)),
  };
}

/** Escape and serialize a parsed table to RFC 4180 CSV. */
export function toCSV(headers: string[], rows: string[][]): string {
  const cell = (v: string) => {
    const s = String(v ?? "");
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(cell).join(","), ...rows.map((r) => r.map(cell).join(","))].join("\n");
}

/** Tab-separated rows for pasting cleanly into Excel, Google Sheets, and Apple Numbers. */
export function toTSV(headers: string[], rows: string[][]): string {
  const clean = (v: string) => String(v ?? "").replace(/[\t\r\n]+/g, " ");
  return [headers.map(clean).join("\t"), ...rows.map((r) => r.map(clean).join("\t"))].join("\n");
}

/**
 * Aligned monospaced Markdown table matching Swarm's CopiedTable format:
 * right-aligns numeric columns and escapes literal pipes.
 */
export function toAlignedMarkdown(headers: string[], rows: string[][], numericCols: boolean[] = []): string {
  const escPipe = (v: string) => String(v ?? "").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
  const all = [headers.map(escPipe), ...rows.map((r) => headers.map((_, i) => escPipe(r[i] ?? "")))];
  const widths = headers.map((_, c) => Math.max(3, ...all.map((r) => r[c].length)));
  const pad = (s: string, w: number, right: boolean) =>
    right ? " ".repeat(Math.max(0, w - s.length)) + s : s + " ".repeat(Math.max(0, w - s.length));
  const formatRow = (r: string[]) =>
    "| " + r.map((c, i) => pad(c, widths[i], Boolean(numericCols[i]))).join(" | ") + " |";
  const rule =
    "| " +
    widths
      .map((w, i) => (numericCols[i] ? "-".repeat(Math.max(2, w - 1)) + ":" : "-".repeat(w)))
      .join(" | ") +
    " |";
  return [formatRow(all[0]), rule, ...all.slice(1).map(formatRow)].join("\n");
}
