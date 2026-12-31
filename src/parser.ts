import { humanizeLabel, parseDateMs, parseNumericCell } from "./format.js";
import { CHART_PALETTES } from "./theme.js";
import { parseFlowGraph } from "./renderers/flow.js";
import type {
  CanonicalVizType,
  ParsedCell,
  ParsedRow,
  ThemeInput,
  ThemePresetName,
  ValidationIssue,
  ValidationResult,
  VizSpec,
} from "./types.js";

const TYPE_ALIASES: Record<string, CanonicalVizType> = {
  kpi: "kpi",
  kpis: "kpi",
  kpi_card: "kpi",
  kpi_cards: "kpi",
  metric: "kpi",
  metrics: "kpi",
  metrics_grid: "kpi",
  stat: "kpi",
  stats: "kpi",
  bar: "bar",
  bars: "bar",
  hbar: "bar",
  bar_chart: "bar",
  horizontal_bar: "bar",
  grouped_bar: "bar",
  stacked_bar: "bar",
  column: "column",
  columns: "column",
  vbar: "column",
  column_chart: "column",
  vertical_bar: "column",
  stacked_column: "column",
  line: "line",
  lines: "line",
  line_chart: "line",
  trend: "line",
  time_series: "line",
  area: "area",
  area_chart: "area",
  scatter: "scatter",
  scatter_plot: "scatter",
  bubble: "scatter",
  pareto: "scatter",
  donut: "donut",
  donut_chart: "donut",
  pie: "donut",
  pie_chart: "donut",
  ring: "donut",
  stack: "stack",
  stacked: "stack",
  stacked_100: "stack",
  percent_bar: "stack",
  composition: "stack",
  table: "table",
  data_table: "table",
  sortable_table: "table",
  grid: "grid",
  dashboard: "grid",
  callout: "callout",
  note: "callout",
  summary: "callout",
  alert: "callout",
  insight: "callout",
  takeaway: "callout",
  flow: "flow",
  flowchart: "flow",
  diagram: "flow",
  architecture: "flow",
  pipeline: "flow",
  dag: "flow",
  workflow: "flow",
  state: "flow",
  system: "flow",
};

const STACKED_TYPE_HINTS = new Set(["stacked_bar", "stacked_column"]);

function stripQuotes(s: string): string {
  const t = s.trim();
  if (t.length >= 2 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))) {
    return t.slice(1, -1).trim();
  }
  return t;
}

function normalizeTypeKey(raw: string): string {
  return stripQuotes(raw).toLowerCase().replace(/[\s-]+/g, "_");
}

function looksLikePipeLine(trimmed: string): boolean {
  if (trimmed.startsWith("|")) return true;
  // Accept pipe tables without outer pipes (e.g. `Region | Q4` or `--- | ---`)
  return trimmed.includes("|") && !trimmed.startsWith("{") && !trimmed.startsWith("[") && !/^[a-z][a-z0-9_-]*:\s/i.test(trimmed);
}

/** Convert a JSON object spec `{ type, title, data: [...] }` emitted by JSON-trained models into declarative source. */
function jsonObjectToSource(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  try {
    const obj = JSON.parse(trimmed);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
    const data = obj.data ?? obj.rows ?? obj.values ?? obj.items;
    const hasKnown = Boolean(obj.type || obj.chart || obj.kind || data);
    if (!hasKnown) return null;
    const out: string[] = [];
    const scalarKeys = [
      "type", "chart", "kind", "title", "sub", "subtitle", "note", "unit", "xunit",
      "x", "y", "xlabel", "ylabel", "scale", "xscale", "min", "max", "target",
      "target_label", "stacked", "smooth", "points", "frontier", "highlight", "tone",
      "databars", "heatmap", "searchable", "columns", "cols", "theme", "preset",
      "palette", "direction", "accent", "bg", "ink", "font", "mono", "radius", "footer", "body", "text",
    ];
    for (const k of scalarKeys) {
      if (obj[k] !== undefined && obj[k] !== null && typeof obj[k] !== "object") {
        out.push(`${k}: ${String(obj[k])}`);
      }
    }
    if (Array.isArray(obj.palette) || Array.isArray(obj.colors)) {
      const arr = (obj.palette || obj.colors).map(String).join(", ");
      if (arr) out.push(`palette: ${arr}`);
    }
    if (Array.isArray(data)) {
      out.push("");
      out.push(JSON.stringify(data));
    }
    return out.join("\n");
  } catch {
    return null;
  }
}

const VALID_FRONTIERS = new Set(["up-left", "up-right", "down-left", "down-right"]);
const VALID_PRESETS = new Set<ThemePresetName>(["light", "dark", "auto", "paper", "neutral"]);
const VALID_TONES = new Set(["info", "note", "positive", "warning"]);

function parseBool(v: string | undefined, fallback: boolean): boolean {
  if (v === undefined) return fallback;
  const s = v.trim().toLowerCase();
  if (["true", "yes", "1", "on"].includes(s)) return true;
  if (["false", "no", "0", "off"].includes(s)) return false;
  return fallback;
}

function parseOptionalNumber(v: string | undefined): number | null {
  if (v === undefined || !v.trim()) return null;
  const n = parseNumericCell(v).value;
  return n !== null && Number.isFinite(n) ? n : null;
}

function splitPipeRow(line: string): string[] {
  let work = line.trim();
  if (work.startsWith("|")) work = work.slice(1);
  if (work.endsWith("|")) work = work.slice(0, -1);
  // Respect escaped \| inside cell text
  const out: string[] = [];
  let cur = "";
  for (let i = 0; i < work.length; i++) {
    if (work[i] === "\\" && work[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (work[i] === "|") {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += work[i];
    }
  }
  out.push(cur.trim());
  return out;
}

function isSeparatorRow(line: string): boolean {
  return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(line.trim());
}

/** RFC 4180 CSV splitter for inline CSV data blocks. */
function parseCSVLines(lines: string[]): string[][] {
  const rows: string[][] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const cells: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        cells.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    rows.push(cells);
  }
  return rows;
}

function buildCell(raw: string): ParsedCell {
  const trimmed = String(raw ?? "").trim();
  const boldMatch = trimmed.match(/^\*\*(.+)\*\*$/);
  const text = boldMatch ? boldMatch[1].trim() : trimmed;
  const num = parseNumericCell(text);
  const dateMs = num.value === null ? parseDateMs(text) : null;
  return {
    raw: trimmed,
    text,
    value: num.value,
    prefix: num.prefix,
    suffix: num.suffix,
    bold: Boolean(boldMatch),
    isPercent: num.isPercent,
    isCurrency: num.isCurrency,
    dateMs,
  };
}

function splitLabelAndSub(raw: string): { label: string; sub: string } {
  const trimmed = raw.replace(/^\*\*(.+)\*\*$/, "$1").trim();
  const idx = trimmed.indexOf("; ");
  if (idx < 0) return { label: trimmed, sub: "" };
  return {
    label: trimmed.slice(0, idx).trim(),
    sub: trimmed.slice(idx + 2).trim(),
  };
}

function parseYamlObjectList(lines: string[]): string[][] | null {
  const nonEmpty = lines.map((l) => l.trim()).filter(Boolean);
  if (nonEmpty.length === 0 || !/^-\s+[a-z][a-z0-9_-]*:\s*/i.test(nonEmpty[0])) {
    return null;
  }
  const items: Array<Record<string, string>> = [];
  let cur: Record<string, string> | null = null;
  for (const line of nonEmpty) {
    const startMatch = line.match(/^-\s+([a-z][a-z0-9_-]*):\s*(.*)$/i);
    if (startMatch) {
      cur = {};
      items.push(cur);
      cur[startMatch[1].toLowerCase()] = stripQuotes(startMatch[2]);
      continue;
    }
    const kvMatch = line.match(/^([a-z][a-z0-9_-]*):\s*(.*)$/i);
    if (kvMatch && cur) {
      cur[kvMatch[1].toLowerCase()] = stripQuotes(kvMatch[2]);
      continue;
    }
    return null;
  }
  if (items.length === 0) return null;

  const allKeys = Array.from(new Set(items.flatMap((it) => Object.keys(it))));
  if (allKeys.length < 2) return null;

  const preferredOrder = [
    "metric", "label", "name", "title", "category", "item",
    "value", "amount", "score", "count",
    "delta", "change",
    "note", "sub", "subtitle",
    "spark", "trend",
  ];
  const orderedKeys = [
    ...preferredOrder.filter((k) => allKeys.includes(k)),
    ...allKeys.filter((k) => !preferredOrder.includes(k)),
  ];
  return [
    orderedKeys,
    ...items.map((it) => orderedKeys.map((k) => it[k] ?? "")),
  ];
}

function parseTableFromJSON(rawJson: string): string[][] | null {
  try {
    const parsed = JSON.parse(rawJson);
    if (Array.isArray(parsed) && parsed.length > 0) {
      if (Array.isArray(parsed[0])) {
        return parsed.map((row: unknown[]) => row.map((c) => String(c ?? "")));
      }
      if (typeof parsed[0] === "object" && parsed[0] !== null) {
        const keys = Array.from(
          new Set(parsed.flatMap((obj: Record<string, unknown>) => Object.keys(obj || {})))
        );
        if (keys.length === 0) return null;
        return [keys, ...parsed.map((obj: Record<string, unknown>) => keys.map((k) => String(obj?.[k] ?? "")))];
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Convert natural YAML `grid: 2` / `type: grid` + `panels:` object-list blocks
 * (commonly emitted by 2B-4B models) into standard `type: grid` + `---` panel syntax.
 */
function yamlPanelsGridToSource(raw: string): string | null {
  const lines = raw.split("\n");
  let panelsIdx = -1;
  let isGrid = false;
  let cols = "";
  let title = "";
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) continue;
    const gm = t.match(/^grid\s*:\s*(\d+)\s*$/i);
    if (gm) {
      isGrid = true;
      cols = gm[1];
      continue;
    }
    if (/^(?:type|chart|kind)\s*:\s*(?:grid|dashboard)\s*$/i.test(t)) {
      isGrid = true;
      continue;
    }
    const cm = t.match(/^(?:columns|cols)\s*:\s*(\d+)\s*$/i);
    if (cm) {
      cols = cm[1];
      continue;
    }
    const tm = t.match(/^title\s*:\s*(.+)$/i);
    if (tm && panelsIdx === -1) {
      title = stripQuotes(tm[1]);
      continue;
    }
    if (/^panels\s*:\s*$/i.test(t)) {
      panelsIdx = i;
      break;
    }
  }
  if (!isGrid || panelsIdx < 0) return null;

  const rest = lines.slice(panelsIdx + 1);
  // Find panel-item indentation from the first `- type:` / `- chart:` / `- kind:` line
  let itemIndent = -1;
  for (const l of rest) {
    const m = l.match(/^(\s*)-\s+(?:type|chart|kind)\s*:/i);
    if (m) {
      itemIndent = m[1].length;
      break;
    }
  }
  if (itemIndent < 0) return null;

  const rawPanels: string[][] = [];
  let cur: string[] = [];
  for (const l of rest) {
    const m = l.match(/^(\s*)-\s+(.*)$/);
    if (m && m[1].length === itemIndent && /^(?:type|chart|kind)\s*:/i.test(m[2].trim())) {
      if (cur.length) rawPanels.push(cur);
      cur = [m[2].trim()];
    } else if (cur.length) {
      const stripLen = Math.min(itemIndent + 2, (l.match(/^\s*/) || [""])[0].length);
      cur.push(l.slice(stripLen));
    }
  }
  if (cur.length) rawPanels.push(cur);
  if (rawPanels.length === 0) return null;

  const panelSources: string[] = [];
  for (const panelLines of rawPanels) {
    const headerLines: string[] = [];
    const dataRows: Array<Record<string, string>> = [];
    let inDataList = false;
    let curRow: Record<string, string> | null = null;
    for (const pl of panelLines) {
      const pt = pl.trim();
      if (!pt) continue;
      if (!inDataList && /^(?:metrics|data|rows|items|values)\s*:\s*$/i.test(pt)) {
        inDataList = true;
        continue;
      }
      if (inDataList) {
        const lm = pt.match(/^-\s+([A-Za-z0-9 _-]+?)\s*:\s*(.*)$/);
        if (lm) {
          if (curRow && Object.keys(curRow).length) dataRows.push(curRow);
          curRow = { [lm[1].trim()]: stripQuotes(lm[2]) };
          continue;
        }
        const kvm = pt.match(/^([A-Za-z0-9 _-]+?)\s*:\s*(.*)$/);
        if (kvm && curRow) {
          curRow[kvm[1].trim()] = stripQuotes(kvm[2]);
          continue;
        }
      }
      headerLines.push(pt);
    }
    if (curRow && Object.keys(curRow).length) dataRows.push(curRow);
    if (dataRows.length > 0) {
      const keys = Array.from(new Set(dataRows.flatMap((r) => Object.keys(r))));
      headerLines.push(`| ${keys.join(" | ")} |`);
      headerLines.push(`| ${keys.map(() => "---").join(" | ")} |`);
      for (const r of dataRows) {
        headerLines.push(`| ${keys.map((k) => String(r[k] ?? "").replace(/\|/g, "\\|")).join(" | ")} |`);
      }
    }
    panelSources.push(headerLines.join("\n"));
  }

  const out: string[] = ["type: grid"];
  if (title) out.push(`title: ${title}`);
  if (cols) out.push(`columns: ${cols}`);
  out.push("---");
  out.push(panelSources.join("\n---\n"));
  return out.join("\n");
}

/**
 * Parse and validate a `viz` / `chart` block. Returns structured line-numbered
 * diagnostics for harness validation plus the parsed VizSpec when valid.
 */
export function validateViz(source: string): ValidationResult {
  const issues: ValidationIssue[] = [];
  const rawNorm = String(source ?? "").replace(/\r\n?/g, "\n");
  const norm = jsonObjectToSource(rawNorm) ?? yamlPanelsGridToSource(rawNorm) ?? rawNorm;
  // Strip accidental nested markdown fences (e.g. ```canvas inside a grid panel).
  const lines = norm
    .split("\n")
    .filter((l) => !/^(`{3,}|~{3,})(?:canvas|viz|chart|markdown|md)?\s*$/i.test(l.trim()));

  const opts: Record<string, string> = {};
  const footers: string[] = [];
  const theme: ThemeInput = {};
  let hasThemeOverride = false;

  const pipeLines: Array<{ line: number; text: string }> = [];
  const plainLines: Array<{ line: number; text: string }> = [];
  let inBody = false;
  let gridChildStartIdx = -1;
  let flowBodyStartIdx = -1;

  const FLOW_HEADER_KEYS = new Set([
    "type", "chart", "kind", "title", "sub", "subtitle", "note", "footer",
    "direction", "dir", "rankdir", "theme", "preset", "palette", "colors",
    "accent", "bg", "ink", "font", "mono", "radius",
  ]);

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    const lineNo = i + 1;

    if (!inBody && opts.type && TYPE_ALIASES[normalizeTypeKey(opts.type)] === "flow") {
      if (/^---+$/.test(trimmed)) {
        flowBodyStartIdx = i + 1;
        break;
      }
      const headerKv = trimmed.match(/^(?:-\s+)?([a-z][a-z0-9_-]*):\s*(.*)$/i);
      const isFlowHeader =
        !trimmed ||
        /^#{1,6}\s+/.test(trimmed) ||
        (Boolean(headerKv) && FLOW_HEADER_KEYS.has(headerKv![1].toLowerCase()) && !/(?:<->|-\.->|\.\.>|-->|->|=>)/.test(trimmed));
      if (!isFlowHeader) {
        flowBodyStartIdx = i;
        break;
      }
    }

    if (!inBody && !opts.type && /^(?:graph|flowchart)\s+(?:LR|RL|TB|TD)\s*;?$/i.test(trimmed)) {
      opts.type = "flow";
      flowBodyStartIdx = i;
      break;
    }

    if (!inBody && opts.type && TYPE_ALIASES[normalizeTypeKey(opts.type)] === "grid") {
      if (/^---+$/.test(trimmed)) {
        gridChildStartIdx = i;
        break;
      }
      // Allow omitting the leading `---` before the first child panel (`type: area ...` or `### Heading`)
      if (/^(?:type|chart|kind):\s*\S/i.test(trimmed) || /^#{1,6}\s+\S/.test(trimmed)) {
        gridChildStartIdx = i - 1;
        break;
      }
    }

    if (!trimmed) {
      if (inBody && plainLines.length > 0) plainLines.push({ line: lineNo, text: "" });
      continue;
    }

    // Ignore stray YAML wrapper keys like `data:` or `rows:` before a table/JSON/CSV body
    if (!inBody && /^(?:data|rows|values|items):\s*$/i.test(trimmed)) {
      continue;
    }

    // Accept accidental markdown headings (e.g. `### Median MTTR trend`) before `type:` inside blocks or grid panels
    if (!inBody) {
      const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
      if (headingMatch) {
        if (!opts.title) opts.title = stripQuotes(headingMatch[1]);
        continue;
      }
    }

    if (!inBody && looksLikePipeLine(trimmed)) {
      inBody = true;
      if (!isSeparatorRow(trimmed)) pipeLines.push({ line: lineNo, text: trimmed });
      continue;
    }

    if (inBody) {
      if (looksLikePipeLine(trimmed)) {
        if (!isSeparatorRow(trimmed)) pipeLines.push({ line: lineNo, text: trimmed });
      } else {
        // Key lines may also appear after the table (e.g., `note:` or `footer:`).
        const postKey = trimmed.match(/^(note|footer|site|theme|accent|preset|font|mono|bg|radius):\s*(.*)$/i);
        if (postKey && pipeLines.length > 0) {
          const k = postKey[1].toLowerCase();
          const v = stripQuotes(postKey[2]);
          if (k === "footer") footers.push(v);
          else if (k === "theme" || k === "preset") {
            if (VALID_PRESETS.has(v as ThemePresetName)) {
              theme.preset = v as ThemePresetName;
              hasThemeOverride = true;
            }
          } else if (k === "accent") {
            theme.accent = v;
            hasThemeOverride = true;
          } else if (k === "font") {
            theme.font = v;
            hasThemeOverride = true;
          } else if (k === "mono") {
            theme.mono = v;
            hasThemeOverride = true;
          } else if (k === "bg") {
            theme.bg = v;
            hasThemeOverride = true;
          } else if (k === "radius") {
            const rn = Number.parseFloat(v);
            if (Number.isFinite(rn)) {
              theme.radius = rn;
              hasThemeOverride = true;
            }
          } else {
            opts[k] = v;
          }
        } else {
          plainLines.push({ line: lineNo, text: raw });
        }
      }
      continue;
    }

    // Header key: value parsing (before table, YAML object list, or JSON/CSV body)
    if (trimmed.startsWith("[") || trimmed.startsWith("{") || /^-\s+[a-z][a-z0-9_-]*:\s*/i.test(trimmed)) {
      inBody = true;
      plainLines.push({ line: lineNo, text: raw });
      continue;
    }

    const kv = trimmed.match(/^([a-z][a-z0-9_-]*):\s*(.*)$/i);
    if (kv && !trimmed.includes(",")) {
      const rawKey = kv[1].toLowerCase();
      const k = rawKey === "chart" || rawKey === "kind" ? "type" : rawKey;
      const v = stripQuotes(kv[2]);
      if (k === "footer") {
        footers.push(v);
      } else if (k === "theme" || k === "preset") {
        if (VALID_PRESETS.has(v.toLowerCase() as ThemePresetName)) {
          theme.preset = v.toLowerCase() as ThemePresetName;
          hasThemeOverride = true;
        } else {
          issues.push({
            line: lineNo,
            severity: "warning",
            message: `Unknown theme preset "${v}". Use light, dark, or auto.`,
          });
        }
      } else if (k === "accent") {
        theme.accent = v;
        hasThemeOverride = true;
      } else if (k === "bg") {
        theme.bg = v;
        hasThemeOverride = true;
      } else if (k === "ink") {
        theme.ink = v;
        hasThemeOverride = true;
      } else if (k === "font") {
        theme.font = v;
        hasThemeOverride = true;
      } else if (k === "mono") {
        theme.mono = v;
        hasThemeOverride = true;
      } else if (k === "radius") {
        const rn = Number.parseFloat(v);
        if (Number.isFinite(rn)) {
          theme.radius = rn;
          hasThemeOverride = true;
        }
      } else if (k === "colors" || k === "palette") {
        // Explicit hex palette override e.g. `palette: #1f5a5c, #c4843d, #4a6fa5`,
        // or named palette override e.g. `palette: focus` / `palette: sage`.
        if (v.includes("#")) {
          theme.series = v.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
          hasThemeOverride = true;
        } else if (v.toLowerCase() in CHART_PALETTES) {
          theme.palette = v.toLowerCase() as keyof typeof CHART_PALETTES;
          hasThemeOverride = true;
        } else {
          opts[k] = v;
        }
      } else {
        opts[k] = v;
      }
      continue;
    }

    // Comma-separated header/value line or callout prose
    const kvComma = trimmed.match(/^([a-z][a-z0-9_-]*):\s*(.*)$/i);
    if (kvComma && ["title", "sub", "subtitle", "note", "footer", "font", "mono", "palette", "colors", "x", "y", "target_label"].includes(kvComma[1].toLowerCase())) {
      const k = kvComma[1].toLowerCase();
      const v = stripQuotes(kvComma[2]);
      if (k === "footer") footers.push(v);
      else if (k === "font") {
        theme.font = v;
        hasThemeOverride = true;
      } else if (k === "mono") {
        theme.mono = v;
        hasThemeOverride = true;
      } else if (k === "palette" || k === "colors") {
        if (v.includes("#")) {
          theme.series = v.split(",").map((s) => s.trim()).filter(Boolean);
          hasThemeOverride = true;
        } else if (v.toLowerCase() in CHART_PALETTES) {
          theme.palette = v.toLowerCase() as keyof typeof CHART_PALETTES;
          hasThemeOverride = true;
        }
        hasThemeOverride = true;
      } else {
        opts[k] = v;
      }
      continue;
    }

    inBody = true;
    plainLines.push({ line: lineNo, text: raw });
  }

  const rawType = normalizeTypeKey(opts.type || "bar");
  const type = TYPE_ALIASES[rawType];
  if (!type) {
    issues.push({
      line: 1,
      severity: "error",
      message: `Unknown chart type "${rawType}". Use one of: kpi, bar, column, line, area, scatter, donut, stack, table, callout, grid, flow.`,
    });
    return { valid: false, issues };
  }
  if (STACKED_TYPE_HINTS.has(rawType) && opts.stacked === undefined) {
    opts.stacked = "true";
  }

  // Handle declarative `flow` architecture / pipeline / state diagrams
  if (type === "flow") {
    const dirRaw = (opts.direction || opts.dir || opts.rankdir || "lr").trim().toLowerCase();
    const dir: "lr" | "tb" = dirRaw === "tb" || dirRaw === "td" || dirRaw === "vertical" || dirRaw === "down" ? "tb" : "lr";
    const flowLines =
      flowBodyStartIdx >= 0 ? lines.slice(flowBodyStartIdx) : plainLines.map((p) => p.text);
    const flowGraph = parseFlowGraph(flowLines, dir);
    if (flowGraph.nodes.length === 0) {
      issues.push({
        line: 1,
        severity: "error",
        message: "Flow diagram needs at least one node or edge (for example: Client[Browser] -> Server[API]: HTTPS).",
      });
      return { valid: false, issues };
    }
    return {
      valid: true,
      issues,
      spec: {
        type: "flow",
        title: opts.title || "",
        subtitle: opts.sub || opts.subtitle || "",
        note: opts.note || "",
        footer: footers,
        unit: "",
        xunit: "",
        xLabel: "",
        yLabel: "",
        scale: "linear",
        xscale: "linear",
        min: null,
        max: null,
        target: null,
        targetLabel: "",
        stacked: false,
        smooth: false,
        points: false,
        frontier: "",
        highlight: "",
        tone: "info",
        interactive: true,
        databars: false,
        heatmap: false,
        searchable: false,
        maxSlices: 5,
        columns: 1,
        theme: hasThemeOverride ? theme : undefined,
        rowHeader: "",
        headers: [],
        rows: [],
        bodyText: "",
        direction: flowGraph.direction,
        flowGraph,
        rawSource: source,
      },
    };
  }

  // Handle multi-panel `grid` dashboard blocks separated by `---`
  if (type === "grid") {
    const rest = gridChildStartIdx >= 0 ? lines.slice(gridChildStartIdx + 1).join("\n") : plainLines.map((p) => p.text).join("\n");
    const segments = rest
      .split(/\n\s*---+\s*\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (segments.length === 0) {
      issues.push({
        line: 1,
        severity: "error",
        message: "Grid block needs one or more child panels separated by --- lines.",
      });
      return { valid: false, issues };
    }
    const children: VizSpec[] = [];
    for (let idx = 0; idx < segments.length; idx++) {
      const res = validateViz(segments[idx]);
      if (!res.valid || !res.spec) {
        issues.push({
          line: 1,
          severity: "error",
          message: `Grid panel ${idx + 1}: ${res.issues[0]?.message || "invalid block"}`,
        });
        return { valid: false, issues };
      }
      children.push(res.spec);
    }
    const cols = Math.max(1, Math.min(4, Number.parseInt(opts.columns || opts.cols || "2", 10) || 2));
    return {
      valid: true,
      issues,
      spec: {
        type: "grid",
        title: opts.title || "",
        subtitle: opts.sub || opts.subtitle || "",
        note: opts.note || "",
        footer: footers,
        unit: "",
        xunit: "",
        xLabel: "",
        yLabel: "",
        scale: "linear",
        xscale: "linear",
        min: null,
        max: null,
        target: null,
        targetLabel: "",
        stacked: false,
        smooth: false,
        points: false,
        frontier: "",
        highlight: "",
        tone: "info",
        interactive: true,
        databars: false,
        heatmap: false,
        searchable: false,
        maxSlices: 5,
        columns: cols,
        theme: hasThemeOverride ? theme : undefined,
        rowHeader: "",
        headers: [],
        rows: [],
        bodyText: "",
        children,
        rawSource: source,
      },
    };
  }

  // Handle `callout` prose block
  if (type === "callout") {
    const toneRaw = (opts.tone || "info").toLowerCase();
    const tone = (VALID_TONES.has(toneRaw) ? toneRaw : "info") as VizSpec["tone"];
    const bodyText = plainLines.map((p) => p.text).join("\n").trim() || opts.body || opts.text || opts.note || "";
    if (!bodyText && !opts.title) {
      issues.push({ line: 1, severity: "error", message: "Callout block needs a title or body text." });
      return { valid: false, issues };
    }
    return {
      valid: true,
      issues,
      spec: {
        type: "callout",
        title: opts.title || "",
        subtitle: opts.sub || opts.subtitle || "",
        note: opts.note || "",
        footer: footers,
        unit: "",
        xunit: "",
        xLabel: "",
        yLabel: "",
        scale: "linear",
        xscale: "linear",
        min: null,
        max: null,
        target: null,
        targetLabel: "",
        stacked: false,
        smooth: false,
        points: false,
        frontier: "",
        highlight: "",
        tone,
        interactive: false,
        databars: false,
        heatmap: false,
        searchable: false,
        maxSlices: 5,
        columns: 1,
        theme: hasThemeOverride ? theme : undefined,
        rowHeader: "",
        headers: [],
        rows: [],
        bodyText,
        rawSource: source,
      },
    };
  }

  // Extract tabular matrix from pipe table, YAML object list, JSON array, or inline CSV
  let matrix: string[][] = [];
  if (pipeLines.length > 0) {
    matrix = pipeLines.map((p) => splitPipeRow(p.text));
  } else if (plainLines.length > 0) {
    const joined = plainLines.map((p) => p.text).join("\n").trim();
    const yamlMatrix = parseYamlObjectList(plainLines.map((p) => p.text));
    if (yamlMatrix) {
      matrix = yamlMatrix;
    } else if (joined.startsWith("[") || joined.startsWith("{")) {
      const parsedJson = parseTableFromJSON(joined);
      if (parsedJson) {
        matrix = parsedJson;
      } else {
        issues.push({ line: plainLines[0].line, severity: "error", message: "Could not parse JSON data array." });
        return { valid: false, issues };
      }
    } else if (plainLines.some((p) => p.text.includes(","))) {
      matrix = parseCSVLines(plainLines.map((p) => p.text));
    }
  }

  if (matrix.length < 2) {
    issues.push({
      line: pipeLines[0]?.line || plainLines[0]?.line || 1,
      severity: "error",
      message: `Chart "${opts.title || type}" needs a header row and at least one data row (for example: | Label | Value | followed by | Item A | 42 |).`,
    });
    return { valid: false, issues };
  }

  const headRow = matrix[0];
  if (headRow.length < 2) {
    issues.push({
      line: pipeLines[0]?.line || 1,
      severity: "error",
      message: "Data table needs at least two columns (for example: | Label | Value |).",
    });
    return { valid: false, issues };
  }

  const keepRawLabels = parseBool(opts.raw_labels ?? opts.rawlabels, false) || !parseBool(opts.humanize, true);
  const fmtHeader = (s: string) => (keepRawLabels ? s : humanizeLabel(s));
  const rowHeader = fmtHeader(headRow[0]);
  const headers = headRow.slice(1).map(fmtHeader);
  const rows: ParsedRow[] = matrix.slice(1).map((r) => {
    const { label, sub } = splitLabelAndSub(r[0] ?? "");
    const cells = headers.map((_, idx) => buildCell(r[idx + 1] ?? ""));
    return { label, sub, cells };
  });

  // Type-specific numeric validation so broken LLM blocks fail fast and clearly
  if (type === "scatter") {
    if (headers.length < 2) {
      issues.push({ line: 1, severity: "error", message: "Scatter chart needs at least X and Y columns (for example: | Name | Latency | Score |)." });
      return { valid: false, issues };
    }
    const validPts = rows.filter((r) => r.cells[0]?.value !== null && r.cells[1]?.value !== null);
    if (validPts.length === 0) {
      issues.push({ line: 1, severity: "error", message: "Scatter chart needs numeric X and Y values in each data row." });
      return { valid: false, issues };
    }
  } else if (["bar", "column", "line", "area", "donut", "stack"].includes(type)) {
    const anyNum = rows.some((r) => r.cells.some((c) => c.value !== null));
    if (!anyNum) {
      issues.push({ line: 1, severity: "error", message: `Chart type "${type}" requires at least one numeric value (or switch to type: table for text-only data).` });
      return { valid: false, issues };
    }
  }

  const frontierRaw = (opts.frontier || "").toLowerCase();
  const frontier = (VALID_FRONTIERS.has(frontierRaw) ? frontierRaw : "") as VizSpec["frontier"];

  // Infer common unit/currency suffix if user omitted `unit:`
  let unit = opts.unit ?? "";
  if (!unit && type !== "table" && type !== "kpi" && type !== "scatter") {
    const allCells = rows.flatMap((r) => r.cells).filter((c) => c.value !== null);
    if (allCells.length > 0 && allCells.every((c) => c.isPercent)) {
      unit = "%";
    }
  }

  const spec: VizSpec = {
    type,
    title: opts.title || "",
    subtitle: opts.sub || opts.subtitle || "",
    note: opts.note || "",
    footer: footers,
    unit,
    xunit: opts.xunit || "",
    xLabel: fmtHeader(opts.x || opts.xlabel || ""),
    yLabel: fmtHeader(opts.y || opts.ylabel || ""),
    scale: (opts.scale || "").toLowerCase() === "log" ? "log" : "linear",
    xscale: (opts.xscale || "").toLowerCase() === "log" ? "log" : "linear",
    min: parseOptionalNumber(opts.min),
    max: parseOptionalNumber(opts.max),
    target: parseOptionalNumber(opts.target),
    targetLabel: opts.target_label || opts.targetlabel || (opts.target ? `Target ${opts.target}` : ""),
    stacked: parseBool(opts.stacked, type === "stack"),
    smooth: parseBool(opts.smooth, false),
    points: parseBool(opts.points, rows.length <= 16),
    frontier,
    highlight: opts.highlight || "",
    tone: "info",
    interactive: parseBool(opts.interactive, true),
    databars: parseBool(opts.databars, false),
    heatmap: parseBool(opts.heatmap, false),
    searchable: parseBool(opts.searchable, rows.length >= 8),
    maxSlices: Math.max(2, Math.min(8, Number.parseInt(opts.max_slices || opts.maxslices || "5", 10) || 5)),
    columns: opts.columns || opts.cols ? Math.max(1, Math.min(4, Number.parseInt(opts.columns || opts.cols, 10) || 2)) : 0,
    theme: hasThemeOverride ? theme : undefined,
    rowHeader,
    headers,
    rows,
    bodyText: "",
    rawSource: source,
  };

  return { valid: true, issues, spec };
}

export function parseViz(source: string): VizSpec {
  const res = validateViz(source);
  if (!res.valid || !res.spec) {
    throw new Error(res.issues[0]?.message || "Invalid visualization block.");
  }
  return res.spec;
}
