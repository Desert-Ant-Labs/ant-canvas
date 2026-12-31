/**
 * Declarative interactive Scratchpad apps (`kind: "app"`).
 *
 * Models emit compact typed controls (sliders, segmented pills, toggles,
 * selects, optional one-click presets) plus a pure JS compute body returning
 * `{ kpis, chart, charts, table, note }`.
 *
 * AntCanvas renders the full Desert Ant Labs / Swarm UI automatically with
 * live teal-filled sliders, preset chips, Reset button, dark/light & palette
 * parity, and strict-CSP zero-eval runtime execution.
 */

import type { ValidationIssue } from "./types.js";

export type AppControlType = "range" | "segmented" | "select" | "toggle" | "number";

export interface AppControlSpec {
  id: string;
  label: string;
  type: AppControlType;
  value: number | string | boolean;
  min?: number;
  max?: number;
  step?: number;
  options?: Array<string | number>;
  prefix?: string;
  unit?: string;
}

export interface AppPresetSpec {
  label: string;
  values: Record<string, number | string | boolean>;
}

export interface ParsedAppSpec {
  title: string;
  subtitle: string;
  reset: boolean;
  controls: AppControlSpec[];
  presets: AppPresetSpec[];
  compute: string;
}

const JS_RESERVED = new Set([
  "break", "case", "catch", "class", "const", "continue", "debugger", "default",
  "delete", "do", "else", "enum", "export", "extends", "false", "finally", "for",
  "function", "if", "import", "in", "instanceof", "let", "new", "null", "return",
  "super", "switch", "this", "throw", "true", "try", "typeof", "var", "void",
  "while", "with", "yield", "await", "arguments", "eval",
  "state", "fmt", "usd", "window", "document", "globalThis", "self", "parent", "top", "fetch", "process",
]);

function stripQuotes(raw: string): string {
  const s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function parseScalar(raw: string): string | number | boolean {
  const s = raw.trim();
  if (!s) return "";
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  if (s === "true") return true;
  if (s === "false") return false;
  if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return n;
  }
  return s;
}

function parseBool(raw: unknown): boolean {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "string") return !/^(?:false|0|no|off|)$/i.test(raw.trim());
  return Boolean(raw);
}

function parseOptionsValue(raw: string): Array<string | number> {
  const s = raw.trim();
  if (s.startsWith("[") && s.endsWith("]")) {
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed)) {
        return parsed.filter((v) => typeof v === "string" || typeof v === "number");
      }
    } catch {
      return s
        .slice(1, -1)
        .split(",")
        .map((part) => parseScalar(part))
        .filter((v): v is string | number => typeof v === "string" || typeof v === "number");
    }
  }
  return s
    .split(",")
    .map((part) => parseScalar(part))
    .filter((v): v is string | number => typeof v === "string" || typeof v === "number");
}

function toSafeJsIdent(raw: string, used: Set<string>): string {
  let clean = String(raw || "")
    .trim()
    .replace(/[^A-Za-z0-9_$]+/g, "_")
    .replace(/^_+/, "")
    .replace(/_+$/, "");
  if (!clean || /^[0-9]/.test(clean)) clean = `p_${clean || "val"}`;
  if (JS_RESERVED.has(clean)) clean = `${clean}_val`;
  let candidate = clean;
  let n = 2;
  while (used.has(candidate)) {
    candidate = `${clean}_${n++}`;
  }
  used.add(candidate);
  return candidate;
}

const VALID_PREFIX_RE = /^(?:[$€£¥₹₩~+\-<>≈]|US\$|CA\$|AU\$|NZ\$|HK\$|S\$)$/;

function normalizePrefixAndUnit(rawPrefix: unknown, rawUnit: unknown, rawSuffix: unknown): { prefix: string; unit: string } {
  let prefix = rawPrefix !== undefined ? stripQuotes(String(rawPrefix)).trim() : "";
  let unit = rawUnit !== undefined ? stripQuotes(String(rawUnit)).trim() : rawSuffix !== undefined ? stripQuotes(String(rawSuffix)).trim() : "";
  if (prefix && !VALID_PREFIX_RE.test(prefix)) {
    if (!unit) {
      unit = prefix;
    } else if (prefix.toLowerCase() !== unit.toLowerCase() && !unit.toLowerCase().startsWith(prefix.toLowerCase())) {
      unit = `${prefix} ${unit}`;
    }
    prefix = "";
  }
  return { prefix, unit };
}

function aliasIdentifiersFor(id: string, existingIds: Set<string>): string[] {
  const out: string[] = [];
  if (id.includes("_")) {
    const camel = id.replace(/_+([A-Za-z0-9])/g, (_, c: string) => c.toUpperCase());
    if (camel !== id && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(camel) && !JS_RESERVED.has(camel) && !existingIds.has(camel)) {
      out.push(camel);
    }
  }
  if (/[a-z][A-Z]/.test(id)) {
    const snake = id.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
    if (snake !== id && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(snake) && !JS_RESERVED.has(snake) && !existingIds.has(snake)) {
      out.push(snake);
    }
  }
  return out;
}

function buildVarBindings(controls: AppControlSpec[]): { bindings: string; allNames: string[] } {
  const exactIds = new Set(controls.map((c) => c.id));
  const usedAliases = new Set<string>(exactIds);
  const parts: string[] = [];
  const allNames: string[] = [];
  for (const c of controls) {
    parts.push(`var ${c.id}=__s.${c.id};`);
    allNames.push(c.id);
    for (const alias of aliasIdentifiersFor(c.id, usedAliases)) {
      usedAliases.add(alias);
      parts.push(`var ${alias}=__s.${c.id};`);
      allNames.push(alias);
    }
  }
  return { bindings: parts.join(""), allNames };
}

function normalizeControl(raw: Record<string, unknown>, used: Set<string>, idx: number): AppControlSpec {
  const rawLabel = String(raw.label ?? raw.name ?? raw.title ?? raw.id ?? `Parameter ${idx + 1}`).trim();
  const id = toSafeJsIdent(String(raw.id ?? rawLabel), used);

  const rawOpts = raw.options ?? raw.choices;
  let options: Array<string | number> | undefined;
  if (Array.isArray(rawOpts)) {
    options = rawOpts
      .map((v) => (typeof v === "number" ? v : typeof v === "string" ? parseScalar(v) : String(v)))
      .filter((v): v is string | number => typeof v === "string" || typeof v === "number");
  } else if (typeof rawOpts === "string" && rawOpts.trim()) {
    options = parseOptionsValue(rawOpts);
  }

  const rawVal = raw.value !== undefined ? raw.value : raw.default;
  const min = raw.min !== undefined && Number.isFinite(Number(raw.min)) ? Number(raw.min) : undefined;
  const max = raw.max !== undefined && Number.isFinite(Number(raw.max)) ? Number(raw.max) : undefined;
  const step = raw.step !== undefined && Number.isFinite(Number(raw.step)) && Number(raw.step) > 0 ? Number(raw.step) : undefined;

  const rawType = String(raw.type ?? "").trim().toLowerCase();
  let type: AppControlType = "range";
  if (rawType === "toggle" || rawType === "checkbox" || rawType === "bool" || rawType === "boolean" || typeof rawVal === "boolean") {
    type = "toggle";
  } else if (rawType === "select" || (options && options.length > 5)) {
    type = "select";
  } else if (rawType === "segmented" || rawType === "pills" || (options && options.length > 0)) {
    type = "segmented";
  } else if (rawType === "number" || (min === undefined && max === undefined && rawType !== "range")) {
    type = min !== undefined || max !== undefined ? "range" : "number";
  }

  const { prefix, unit } = normalizePrefixAndUnit(raw.prefix, raw.unit, raw.suffix);

  let value: number | string | boolean;
  if (type === "toggle") {
    value = parseBool(rawVal);
  } else if (type === "segmented" || type === "select") {
    const opts = options && options.length > 0 ? options : ["Option A", "Option B"];
    options = opts;
    if (rawVal !== undefined && opts.some((o) => String(o) === String(rawVal))) {
      value = opts.find((o) => String(o) === String(rawVal))!;
    } else {
      value = opts[0];
    }
  } else {
    const lo = min ?? 0;
    const hi = max !== undefined && max > lo ? max : Math.max(lo + 100, Number(rawVal) || 100);
    const numVal = rawVal !== undefined && Number.isFinite(Number(rawVal)) ? Number(rawVal) : lo;
    value = type === "range" ? Math.min(hi, Math.max(lo, numVal)) : numVal;
    const effStep = step ?? (hi - lo <= 10 ? 0.5 : hi - lo <= 100 ? 1 : Math.pow(10, Math.max(0, Math.floor(Math.log10((hi - lo) / 25)))));
    return {
      id,
      label: rawLabel || id,
      type,
      value,
      min: lo,
      max: hi,
      step: effStep,
      prefix,
      unit,
    };
  }

  return {
    id,
    label: rawLabel || id,
    type,
    value,
    options,
    prefix,
    unit,
  };
}

function buildValidIdMap(controls: AppControlSpec[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const c of controls) {
    const low = c.id.toLowerCase();
    m.set(low, c.id);
    const flat = low.replace(/_/g, "");
    if (!m.has(flat)) m.set(flat, c.id);
  }
  return m;
}

function normalizePreset(raw: Record<string, unknown>, validIds: Map<string, string>): AppPresetSpec | null {
  const label = String(raw.label ?? raw.name ?? raw.title ?? "").trim();
  if (!label) return null;
  const nestedKey = ["values", "params", "state", "controls", "settings"].find(
    (k) => raw[k] && typeof raw[k] === "object" && !Array.isArray(raw[k])
  );
  const src = nestedKey ? (raw[nestedKey] as Record<string, unknown>) : raw;
  const values: Record<string, number | string | boolean> = {};
  for (const [k, v] of Object.entries(src)) {
    const low = k.toLowerCase();
    if (low === "label" || low === "name" || low === "title" || low === "values") continue;
    const snake = k.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
    const mapped =
      validIds.get(low) ??
      validIds.get(low.replace(/[^a-z0-9_$]+/g, "_")) ??
      validIds.get(snake) ??
      validIds.get(low.replace(/[^a-z0-9]+/g, ""));
    if (!mapped) continue;
    if (typeof v === "number" || typeof v === "boolean") values[mapped] = v;
    else if (typeof v === "string") values[mapped] = parseScalar(v);
  }
  return Object.keys(values).length > 0 ? { label, values } : null;
}

function parseInlineObject(raw: string): Record<string, unknown> {
  const s = raw.trim().replace(/^\{/, "").replace(/\}$/, "");
  const out: Record<string, unknown> = {};
  const parts: string[] = [];
  let cur = "";
  let depth = 0;
  let quote = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      cur += ch;
      if (ch === quote && s[i - 1] !== "\\") quote = "";
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === "[" || ch === "{") {
      depth++;
      cur += ch;
    } else if (ch === "]" || ch === "}") {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if (ch === "," && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  for (const part of parts) {
    const colon = part.indexOf(":");
    if (colon <= 0) continue;
    const k = stripQuotes(part.slice(0, colon)).toLowerCase();
    const vRaw = part.slice(colon + 1).trim();
    if (vRaw.startsWith("{") && vRaw.endsWith("}")) {
      out[k] = parseInlineObject(vRaw);
    } else {
      out[k] = k === "options" || k === "choices" ? parseOptionsValue(vRaw) : parseScalar(vRaw);
    }
  }
  return out;
}

function canCompileCompute(code: string, bindings: string): boolean {
  try {
    new Function("__s", "__fmt", "__usd", `"use strict";var state=__s,fmt=__fmt,usd=__usd;${bindings}\n${code}`);
    return true;
  } catch {
    return false;
  }
}

function closesAtEnd(code: string, openIdx: number): boolean {
  let depth = 0;
  let q = "";
  for (let i = openIdx; i < code.length; i++) {
    const ch = code[i];
    if (q) {
      if (ch === "\\") { i++; continue; }
      if (ch === q) q = "";
      continue;
    }
    if (ch === "/" && code[i + 1] === "/") {
      const nl = code.indexOf("\n", i + 2);
      if (nl < 0) return false;
      i = nl;
      continue;
    }
    if (ch === "/" && code[i + 1] === "*") {
      const end = code.indexOf("*/", i + 2);
      if (end < 0) return false;
      i = end + 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") { q = ch; continue; }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return /^\s*;?\s*$/.test(code.slice(i + 1));
    }
  }
  return false;
}

function unwrapSingleTopLevelFunction(code: string, controls: AppControlSpec[]): string {
  const fnMatch = code.match(/^function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(([^)]*)\)\s*\{/);
  if (!fnMatch || !closesAtEnd(code, fnMatch[0].length - 1)) return code;
  const fnName = fnMatch[1];
  const paramStr = fnMatch[2].trim();
  if (!paramStr) return `${code}\nreturn ${fnName}();`;
  if (paramStr.startsWith("{") && paramStr.endsWith("}")) return `${code}\nreturn ${fnName}(state);`;
  const rawParams = paramStr
    .split(",")
    .map((p) => p.replace(/=.*$/, "").trim())
    .filter(Boolean);
  const validIds = buildValidIdMap(controls);
  if (rawParams.length === 1) {
    const low = rawParams[0].toLowerCase();
    const mapped =
      validIds.get(low) ??
      validIds.get(low.replace(/[^a-z0-9_$]+/g, "_")) ??
      validIds.get(low.replace(/[^a-z0-9]+/g, ""));
    return mapped ? `${code}\nreturn ${fnName}(${mapped});` : `${code}\nreturn ${fnName}(state);`;
  }
  const callArgs = rawParams.map((p, idx) => {
    const low = p.toLowerCase();
    if (low === "state" || low === "params" || low === "inputs") return "state";
    if (low === "fmt") return "fmt";
    if (low === "usd") return "usd";
    const mapped =
      validIds.get(low) ??
      validIds.get(low.replace(/[^a-z0-9_$]+/g, "_")) ??
      validIds.get(low.replace(/[^a-z0-9]+/g, ""));
    return mapped ?? controls[idx]?.id ?? "undefined";
  });
  return `${code}\nreturn ${fnName}(${callArgs.join(", ")});`;
}

function normalizeComputeBody(rawCode: string, controls: AppControlSpec[] = []): string {
  // Normalize Unicode Greek question mark `\u037e` (visually identical to `;`) that 2B models occasionally emit.
  let code = String(rawCode || "").replace(/\u037e/g, ";").trim();
  const fenceM = code.match(/^```(?:js|javascript|ts)?\s*\n([\s\S]*?)```\s*$/i);
  if (fenceM) code = fenceM[1].trim();
  const arrowM = code.match(/^\(?([A-Za-z_$][\w$]*|\{[^}]*\}|\s*)\)?\s*=>\s*\{/);
  if (arrowM && closesAtEnd(code, arrowM[0].length - 1)) {
    code = `return (${code.replace(/;\s*$/, "")})(state);`;
  } else {
    code = unwrapSingleTopLevelFunction(code, controls);
    if (/^\s*function\s+compute\s*\(/m.test(code) && !/^\s*return\b/m.test(code)) {
      code = `${code}\nreturn compute(state);`;
    }
  }
  const { bindings, allNames } = buildVarBindings(controls);
  const boundNames = [...allNames, "state", "fmt", "usd"];
  const idGroup = boundNames.map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  // Only rewrite statement-start `const`/`let <boundId> =` to `var <boundId> =` so TDZ self-shadowing
  // (`const model_size = Number(model_size)`) and helper shadowing (`const fmt = ...`) work cleanly.
  code = code.replace(new RegExp(`(^|[;\\n{}])([ \\t]*)(?:const|let)\\s+(${idGroup})\\s*=`, "g"), "$1$2var $3 =");
  // Also rewrite `const { ... } = state` destructuring when it redeclares a bound control variable.
  code = code.replace(/(^|[;\n{}])([ \t]*)(?:const|let)(\s*\{[^}]+\}\s*=)/g, (full, p1: string, p2: string, rest: string) => {
    return new RegExp(`\\b(?:${idGroup})\\b`).test(rest) ? `${p1}${p2}var${rest}` : full;
  });
  // Promote simple `const x = ...` to `let x = ...` when `x` is later reassigned (`x =`, `x +=`, `x++`),
  // preventing `TypeError: Assignment to constant variable` from small models.
  code = code.replace(/(^|[;\n{}])([ \t]*)const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=/g, (full, p1: string, p2: string, name: string, offset: number) => {
    const after = code.slice(offset + full.length);
    const escName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const reassignRe = new RegExp(`(?:^|[^.\\w$])${escName}\\s*(?:=(?![=>])|[+\\-*/%]=|\\+\\+|--)`);
    return reassignRe.test(after) ? `${p1}${p2}let ${name} =` : full;
  });
  // Syntax-error-only fallback repair for small-model punctuation drops (e.g. Gemma 4 omitting semicolons
  // inside classic 3-clause `for (let y = 0 y <= years y++)` headers or between inline declarations).
  // Never touches already-valid JS.
  if (code && !canCompileCompute(code, bindings)) {
    let repaired = code.replace(
      /\bfor\s*\(\s*((?:let|var|const)\s+([A-Za-z_$][\w$]*)\s*=\s*[^;()\n]+?)\s+(\2\s*(?:<=|>=|<|>|!==?|===?)\s*[^;()\n]+?)\s+((?:\+\+|--)\s*\2|\2\s*(?:\+\+|--|\+=|-=|\*=|\/=)[^;()\n]*)\)/g,
      "for ($1; $3; $4)"
    );
    if (!canCompileCompute(repaired, bindings)) {
      repaired = repaired.replace(/([^\s;,{(\n])[ \t]+(?=(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=)/g, "$1; ");
    }
    if (repaired !== code && canCompileCompute(repaired, bindings)) {
      code = repaired;
    }
  }
  return code;
}

/**
 * Parse a declarative `kind: "app"` spec (YAML header + `---` + JS compute body,
 * or JSON object `{ title, controls, presets, compute }`).
 */
export function parseAppSpec(rawSource: string, fallbackTitle = ""): { spec?: ParsedAppSpec; error?: string } {
  const text = String(rawSource ?? "").replace(/\r\n/g, "\n").trim();
  if (!text) return { error: "App specification is empty." };

  // 1. Accept full JSON object form `{ title, subtitle, reset, controls, presets, compute }`
  if (text.startsWith("{") && text.endsWith("}")) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>;
      const rawControls = Array.isArray(obj.controls)
        ? obj.controls
        : Array.isArray(obj.inputs)
          ? obj.inputs
          : [];
      const used = new Set<string>();
      const controls = rawControls
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
        .map((c, idx) => normalizeControl(c, used, idx));
      const validIds = buildValidIdMap(controls);
      const rawPresets = Array.isArray(obj.presets) ? obj.presets : [];
      const presets = rawPresets
        .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === "object"))
        .map((p) => normalizePreset(p, validIds))
        .filter((p): p is AppPresetSpec => p !== null);
      const compute = normalizeComputeBody(String(obj.compute ?? obj.script ?? obj.js ?? ""), controls);
      return {
        spec: {
          title: String(obj.title ?? fallbackTitle ?? "Interactive App").trim() || "Interactive App",
          subtitle: String(obj.subtitle ?? obj.sub ?? "").trim(),
          reset: obj.reset !== false,
          controls,
          presets,
          compute,
        },
      };
    } catch {
      // Fall through to YAML parser
    }
  }

  // 2. Split YAML header and JS compute body on standalone `---` line, `compute:`, or unindented JS start
  const lines = text.split("\n");
  let splitIdx = -1;
  let splitInclusiveBody = false;
  let sawControls = false;
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (i > 0 && trimmed === "---") {
      splitIdx = i;
      break;
    }
    if (/^(?:controls|inputs|params)\s*:/i.test(trimmed)) sawControls = true;
    if (sawControls && /^(?:compute|script|js)\s*:\s*\|?\s*$/i.test(trimmed)) {
      splitIdx = i;
      break;
    }
    // Forgiving fallback: small models occasionally omit `---` before top-level JS statements
    if (sawControls && !/^\s/.test(rawLine) && /^(?:const|let|var|function|return)\b/.test(trimmed)) {
      splitIdx = i;
      splitInclusiveBody = true;
      break;
    }
  }

  if (splitIdx === -1) {
    return { error: "App spec must include controls and a JS compute body separated by a `---` line." };
  }

  const headLines = lines.slice(0, splitIdx);
  const rawBodyLines = splitInclusiveBody ? lines.slice(splitIdx) : lines.slice(splitIdx + 1);
  let bodyStr = rawBodyLines.join("\n");
  if (!splitInclusiveBody && /^(?:compute|script|js)\s*:/i.test(lines[splitIdx].trim())) {
    const nonEmpty = rawBodyLines.filter((l) => l.trim().length > 0);
    const minIndent = nonEmpty.reduce((m, l) => Math.min(m, (l.match(/^\s*/) || [""])[0].length), Infinity);
    if (Number.isFinite(minIndent) && minIndent > 0) {
      bodyStr = rawBodyLines.map((l) => l.slice(minIndent)).join("\n");
    }
  }

  let title = fallbackTitle;
  let subtitle = "";
  let reset = true;
  const rawControls: Array<Record<string, unknown>> = [];
  const rawPresets: Array<Record<string, unknown>> = [];
  let curItem: Record<string, unknown> | null = null;
  let section: "" | "controls" | "presets" = "";

  const flushCur = () => {
    if (!curItem || Object.keys(curItem).length === 0) return;
    if (section === "controls") rawControls.push(curItem);
    else if (section === "presets") rawPresets.push(curItem);
    curItem = null;
  };

  for (const rawLine of headLines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed === "---") continue;

    if (/^(?:controls|inputs|params)\s*:\s*$/i.test(trimmed)) {
      flushCur();
      section = "controls";
      continue;
    }
    if (/^presets\s*:\s*$/i.test(trimmed)) {
      flushCur();
      section = "presets";
      continue;
    }
    const inlineArr = trimmed.match(/^(controls|inputs|params|presets)\s*:\s*(\[[\s\S]+\])$/i);
    if (inlineArr) {
      flushCur();
      const target = inlineArr[1].toLowerCase() === "presets" ? rawPresets : rawControls;
      section = inlineArr[1].toLowerCase() === "presets" ? "presets" : "controls";
      try {
        const arr = JSON.parse(inlineArr[2]);
        if (Array.isArray(arr)) {
          for (const item of arr) {
            if (item && typeof item === "object") target.push(item as Record<string, unknown>);
          }
        }
      } catch {}
      continue;
    }

    if (section) {
      const listStart = trimmed.match(/^-\s*(.*)$/);
      if (listStart) {
        flushCur();
        const rest = listStart[1].trim();
        if (rest.startsWith("{") && rest.endsWith("}")) {
          curItem = parseInlineObject(rest);
        } else {
          curItem = {};
          const kv = rest.match(/^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/);
          if (kv) {
            const k = kv[1].toLowerCase();
            curItem[k] = k === "options" || k === "choices" ? parseOptionsValue(kv[2]) : parseScalar(kv[2]);
          }
        }
        continue;
      }
      if (curItem && /^\s/.test(rawLine)) {
        const kv = trimmed.match(/^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/);
        if (kv) {
          const k = kv[1].toLowerCase();
          const vRaw = kv[2].trim();
          if (vRaw.startsWith("{") && vRaw.endsWith("}")) {
            curItem[k] = parseInlineObject(vRaw);
          } else {
            curItem[k] = k === "options" || k === "choices" ? parseOptionsValue(vRaw) : parseScalar(vRaw);
          }
          continue;
        }
      }
    }

    flushCur();
    section = "";
    const topKv = trimmed.match(/^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/);
    if (topKv) {
      const k = topKv[1].toLowerCase();
      const v = stripQuotes(topKv[2]);
      if (k === "title") title = v;
      else if (k === "subtitle" || k === "sub") subtitle = v;
      else if (k === "reset") reset = v.toLowerCase() !== "false";
    }
  }
  flushCur();

  const used = new Set<string>();
  const controls = rawControls.map((c, idx) => normalizeControl(c, used, idx));
  const validIds = buildValidIdMap(controls);
  const presets = rawPresets
    .map((p) => normalizePreset(p, validIds))
    .filter((p): p is AppPresetSpec => p !== null);
  const compute = normalizeComputeBody(bodyStr, controls);

  return {
    spec: {
      title: title.trim() || "Interactive App",
      subtitle: subtitle.trim(),
      reset,
      controls,
      presets,
      compute,
    },
  };
}

/**
 * Validate a declarative `kind: "app"` spec strictly WITHOUT executing untrusted
 * user/model JS on the host (zero RCE, zero prototype pollution, zero lock deadlock).
 * Syntax-checks the compute body inside a nested closure scope so declaring
 * `const <controlId>` inside the body never causes false syntax collisions.
 */
export function validateAppSpec(rawSource: string, fallbackTitle = ""): {
  valid: boolean;
  spec?: ParsedAppSpec;
  issues: ValidationIssue[];
} {
  const issues: ValidationIssue[] = [];
  const parsed = parseAppSpec(rawSource, fallbackTitle);
  if (!parsed.spec) {
    issues.push({ line: 1, severity: "error", message: parsed.error || "Invalid app specification." });
    return { valid: false, issues };
  }
  const spec = parsed.spec;
  if (spec.controls.length === 0) {
    issues.push({
      line: 1,
      severity: "error",
      message: "App spec needs at least one control under `controls:` (e.g. `- id: amount, label: Amount, min: 100, max: 10000, value: 1000`).",
    });
  }
  if (!spec.compute) {
    issues.push({
      line: 1,
      severity: "error",
      message: "App compute code after `---` is empty. Return `{ kpis: [...], chart: { type: 'line', labels, values } }`.",
    });
  } else if (!/\breturn\b/.test(spec.compute)) {
    issues.push({
      line: 1,
      severity: "error",
      message: "App compute code must include a `return { kpis: [...], chart: {...} }` statement.",
    });
  } else if (/\bdocument\s*\.\s*(?:getElementById|querySelector|querySelectorAll|getElementsBy)/i.test(spec.compute)) {
    const ids = spec.controls.map((c) => c.id).join(", ");
    issues.push({
      line: 1,
      severity: "error",
      message: `In kind='app', do not call document.getElementById/querySelector inside compute. Read control variables directly (${ids}) or via state.`,
    });
  }
  if (issues.length > 0) return { valid: false, spec, issues };

  // Syntax-check ONLY (never invoke on host).
  const { bindings } = buildVarBindings(spec.controls);
  try {
    new Function("__s", "__fmt", "__usd", `"use strict";var state=__s,fmt=__fmt,usd=__usd;${bindings}\n${spec.compute}`);
  } catch (err) {
    if (err instanceof SyntaxError) {
      issues.push({
        line: 1,
        severity: "error",
        message: `App JS syntax error: ${err.message}`,
      });
    }
  }

  return { valid: issues.length === 0, spec, issues };
}

const LT = String.fromCharCode(60);
const CLOSE_SCRIPT_RE = new RegExp(`${LT}\\/script`, "gi");

/**
 * Emit the zero-eval, strict-CSP-compliant inline runtime `<script>` that renders
 * a declarative `kind: "app"` spec into `.sp-root` using Desert Ant Labs UI primitives.
 */
export function buildAppRuntimeHtml(rawSource: string, fallbackTitle = ""): string {
  const parsed = parseAppSpec(rawSource, fallbackTitle);
  if (!parsed.spec) {
    const msg = JSON.stringify(parsed.error || "Invalid app specification.").replace(/</g, "\\u003c");
    return `<div class="sp-root"><div class="card"><div class="av-error" id="sp-app-err"></div></div></div><script>document.getElementById("sp-app-err").textContent=${msg};${LT}/script>`;
  }
  const spec = parsed.spec;
  const specJson = JSON.stringify({
    title: spec.title,
    subtitle: spec.subtitle,
    reset: spec.reset,
    controls: spec.controls,
    presets: spec.presets,
  })
    .replace(/</g, "\\u003c")
    .replace(CLOSE_SCRIPT_RE, "<\\" + "/script");

  const { bindings: varBindings } = buildVarBindings(spec.controls);
  const safeBody = spec.compute.replace(CLOSE_SCRIPT_RE, "<\\" + "/script");

  const runtime = [
    `(function(){var S=${specJson};`,
    `function __compute(__s,__fmt,__usd){"use strict";var state=__s,fmt=__fmt,usd=__usd;${varBindings}\n${safeBody}\n}`,
    `function __fd(d){return typeof d==="number"&&isFinite(d)?Math.max(0,Math.min(8,Math.round(d))):0;}`,
    `function usd(n,d){var x=Number(n);var fd=__fd(d);return isFinite(x)?"$"+x.toLocaleString("en-US",{minimumFractionDigits:fd,maximumFractionDigits:fd}):String(n==null?"":n);}`,
    `function fmt(n,d){if(d==="currency"||d==="$"||d==="usd")return usd(n,2);if(d==="percent"||d==="%"){var p=Number(n);return isFinite(p)?p.toLocaleString("en-US",{maximumFractionDigits:1})+"%":String(n==null?"":n);}var x=Number(n);return isFinite(x)?x.toLocaleString("en-US",{maximumFractionDigits:__fd(d)}):String(n==null?"":n);}`,
    `function fv(c,v){if(typeof v==="boolean")return v?"On":"Off";var t=typeof v==="number"?v.toLocaleString("en-US",{maximumFractionDigits:2}):String(v);var u=c.unit||"";var sp=u&&/^[A-Za-z]{2,}/.test(u)?" ":"";return (c.prefix||"")+t+sp+u;}`,
    `var st={},ui={},pBtns=[],root=document.getElementById("sp-app-root");if(!root)return;S.controls.forEach(function(c){st[c.id]=c.value;});`,
    `function mk(t,cls,txt){var e=document.createElement(t);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;}`,
    `var hdr=mk("div","sp-header"),hc=mk("div","sp-header-copy"),ha=mk("div","row");hc.appendChild(mk("h1","",S.title));if(S.subtitle)hc.appendChild(mk("p","sp-subtitle",S.subtitle));hdr.appendChild(hc);`,
    `if(Array.isArray(S.presets)&&S.presets.length){var ps=mk("div","seg");S.presets.forEach(function(pr){var pb=mk("button","",pr.label);pb.type="button";pb.addEventListener("click",function(){S.controls.forEach(function(c){if(pr.values&&pr.values[c.id]!==undefined){st[c.id]=pr.values[c.id];sy(c);}});syP();run();});ps.appendChild(pb);pBtns.push({el:pb,pr:pr});});ha.appendChild(ps);}`,
    `if(S.reset){var rb=mk("button","btn","Reset");rb.type="button";rb.addEventListener("click",function(){S.controls.forEach(function(c){st[c.id]=c.value;sy(c);});syP();run();});ha.appendChild(rb);}`,
    `if(ha.childNodes.length)hdr.appendChild(ha);root.appendChild(hdr);`,
    `var sp=mk("div","split"),lt=mk("div","controls"),rt=mk("div","stack"),kb=mk("div","kpis"),cb=mk("div","stack"),nb=mk("div","stack"),eb=mk("div","card");eb.hidden=true;`,
    `rt.appendChild(eb);rt.appendChild(kb);rt.appendChild(cb);rt.appendChild(nb);sp.appendChild(lt);sp.appendChild(rt);root.appendChild(sp);`,
    `function spc(r){var mn=parseFloat(r.min||"0"),mx=parseFloat(r.max===""?"100":r.max),v=parseFloat(r.value||"0"),p=mx>mn?Math.max(0,Math.min(100,(v-mn)/(mx-mn)*100)):0;r.style.setProperty("--sp-pct",p.toFixed(2)+"%");}`,
    `function syP(){pBtns.forEach(function(x){var m=Object.keys(x.pr.values||{}).every(function(k){return String(st[k])===String(x.pr.values[k]);});x.el.classList.toggle("is-active",m);x.el.setAttribute("aria-pressed",m?"true":"false");});}`,
    `function sy(c){var u=ui[c.id];if(!u)return;var v=st[c.id];if(u.v)u.v.textContent=fv(c,v);if(c.type==="range"&&u.i){u.i.value=String(v);spc(u.i);}else if((c.type==="number"||c.type==="select")&&u.i){u.i.value=String(v);}else if(c.type==="toggle"&&u.b){u.b.setAttribute("aria-checked",v?"true":"false");}else if(c.type==="segmented"&&u.bs){u.bs.forEach(function(b){var on=String(b.dataset.val)===String(v);b.classList.toggle("is-active",on);b.setAttribute("aria-pressed",on?"true":"false");});}}`,
    `S.controls.forEach(function(c){var bx=mk("div","control"),cid=c.id;if(c.type==="toggle"){var rw=mk("div","control-head"),lb=mk("label","",c.label),sw=mk("button","sp-switch");lb.htmlFor=cid;sw.type="button";sw.id=cid;sw.setAttribute("role","switch");sw.setAttribute("aria-checked",st[c.id]?"true":"false");sw.addEventListener("click",function(){st[c.id]=!st[c.id];sy(c);syP();run();});rw.appendChild(lb);rw.appendChild(sw);bx.appendChild(rw);ui[c.id]={b:sw};}else if(c.type==="segmented"){bx.appendChild(mk("label","",c.label));var sg=mk("div","seg"),bs=[];(c.options||[]).forEach(function(o){var b=mk("button","",fv(c,o));b.type="button";b.dataset.val=String(o);var on=String(o)===String(st[c.id]);b.classList.toggle("is-active",on);b.setAttribute("aria-pressed",on?"true":"false");b.addEventListener("click",function(){st[c.id]=o;sy(c);syP();run();});sg.appendChild(b);bs.push(b);});bx.appendChild(sg);ui[c.id]={bs:bs};}else if(c.type==="select"){var l2=mk("label","",c.label),sl=document.createElement("select");l2.htmlFor=cid;sl.id=cid;(c.options||[]).forEach(function(o){var op=document.createElement("option");op.value=String(o);op.textContent=fv(c,o);sl.appendChild(op);});sl.value=String(st[c.id]);sl.addEventListener("change",function(){var m=(c.options||[]).find(function(o){return String(o)===sl.value;});st[c.id]=m!==undefined?m:sl.value;syP();run();});bx.appendChild(l2);bx.appendChild(sl);ui[c.id]={i:sl};}else if(c.type==="number"){var l3=mk("label","",c.label),ip=document.createElement("input");l3.htmlFor=cid;ip.type="number";ip.id=cid;ip.value=String(st[c.id]);if(c.min!=null)ip.min=String(c.min);if(c.max!=null)ip.max=String(c.max);if(c.step!=null)ip.step=String(c.step);ip.addEventListener("input",function(){var n=Number(ip.value);if(isFinite(n)){st[c.id]=n;syP();run();}});bx.appendChild(l3);bx.appendChild(ip);ui[c.id]={i:ip};}else{var hd=mk("div","control-head"),lb4=mk("label","",c.label),vo=mk("span","control-val",fv(c,st[c.id])),rg=document.createElement("input");lb4.htmlFor=cid;hd.appendChild(lb4);hd.appendChild(vo);bx.appendChild(hd);rg.type="range";rg.id=cid;rg.min=String(c.min!=null?c.min:0);rg.max=String(c.max!=null?c.max:100);rg.step=String(c.step!=null?c.step:1);rg.value=String(st[c.id]);spc(rg);rg.addEventListener("input",function(){st[c.id]=Number(rg.value);vo.textContent=fv(c,st[c.id]);spc(rg);syP();run();});bx.appendChild(rg);ui[c.id]={i:rg,v:vo};}lt.appendChild(bx);});`,
    `function run(){var r;try{r=__compute(st,fmt,usd);eb.hidden=true;}catch(e){var em=String((e&&e.message)||e);eb.hidden=false;eb.textContent="Compute error: "+em;try{if(parent&&parent!==window)parent.postMessage({type:"av-runtime-error",message:em.slice(0,240),line:0,col:0},"*");}catch(_){}return;}if(!r||typeof r!=="object")return;kb.innerHTML="";var ks=Array.isArray(r.kpis)?r.kpis:[];kb.hidden=ks.length===0;var ah=ks.some(function(k){return k&&k.hero;});ks.forEach(function(k,ix){if(!k||typeof k!=="object")return;var tl=mk("div","kpi"+((k.hero||(!ah&&ix===0))?" is-hero":""));tl.appendChild(mk("span","kpi-label",String(k.label||"")));var kv=String(k.value!=null?k.value:"");if(k.prefix&&!kv.startsWith(String(k.prefix)))kv=String(k.prefix)+kv;if(k.unit){var ku=String(k.unit);if((ku==="$"||ku==="€"||ku==="£"||ku==="¥")&&!kv.startsWith(ku))kv=ku+kv;else if(!kv.endsWith(ku))kv+=(/^[A-Za-z]{2,}/.test(ku)?" ":"")+ku;}tl.appendChild(mk("span","kpi-value",kv));if(k.delta||k.sub){var sr=mk("div","row");if(k.delta){var tn=k.tone==="positive"||k.tone==="negative"||k.tone==="warning"?" is-"+k.tone:"";sr.appendChild(mk("span","badge"+tn,String(k.delta)));}if(k.sub)sr.appendChild(mk("span","kpi-sub",String(k.sub)));tl.appendChild(sr);}kb.appendChild(tl);});`,
    `cb.innerHTML="";var ls=[];if(r.chart&&typeof r.chart==="object")ls.push(r.chart);if(Array.isArray(r.charts))r.charts.forEach(function(x){if(x&&typeof x==="object")ls.push(x);});if(r.table&&typeof r.table==="object")ls.push(Object.assign({type:"table"},r.table));ls.forEach(function(ch){var cd=mk("div","card"),hs=mk("div","");cd.appendChild(hs);cb.appendChild(cd);if(window.AntCanvas&&window.AntCanvas.renderChart)window.AntCanvas.renderChart(hs,ch);});`,
    `nb.innerHTML="";var nt=r.note||r.callout;if(nt){var w=mk("div","well");if(typeof nt==="string")w.appendChild(mk("p","muted",nt));else if(typeof nt==="object"){if(nt.title)w.appendChild(mk("h3","",String(nt.title)));if(nt.text||nt.body)w.appendChild(mk("p","muted",String(nt.text||nt.body)));}nb.appendChild(w);}if(window.AntSketch)window.AntSketch.reportHeight();}`,
    `syP();if(window.AntSketch)window.AntSketch.onThemeChange(function(){run();});run();})();`,
  ].join("");

  return `<div class="sp-root" id="sp-app-root"></div><script>${runtime}${LT}/script>`;
}
