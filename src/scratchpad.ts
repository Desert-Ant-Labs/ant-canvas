/**
 * AntCanvas Scratchpad: offline, zero-CDN sandboxed interactive sketch & visual
 * explainer builder, validator, SVG normalizer, and whitespace-tolerant patcher.
 *
 * Shared across Desert Ant CLI Web Chat, standalone HTML export, and Swift AntCanvasKit.
 */

import { buildAppRuntimeHtml, validateAppSpec } from "./app.js";
import { esc, escAttr } from "./format.js";
import { validateViz } from "./parser.js";
import { resolveTheme, themeToCssVars } from "./theme.js";
import type {
  ResolvedTheme,
  ScratchpadBuildOptions,
  ScratchpadEdit,
  ScratchpadKind,
  ScratchpadPatchResult,
  ScratchpadSpec,
  ScratchpadValidationResult,
  ThemeInput,
  ValidationIssue,
} from "./types.js";

const STRICT_CSP =
  "default-src 'none'; script-src 'unsafe-inline' blob: data:; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'; worker-src 'none';";

/**
 * Compact editorial design kit preloaded into every Scratchpad iframe so small
 * models (3B-9B) and flagship models alike write minimal markup and still get
 * warm Desert Ant Labs typography, cards, controls, sliders, and dark-mode parity.
 *
 * Note: html/body intentionally omit min-height:100% so embedded WKWebView hosts
 * can shrink smoothly when collapsible content closes.
 */
export const SCRATCHPAD_KIT_CSS = [
  "*,*::before,*::after{box-sizing:border-box}",
  "[hidden]{display:none!important}",
  ":root{--av-text:var(--av-ink);--av-card:var(--av-surface);--av-bg-card:var(--av-surface);--av-primary:var(--av-s1,#2a626b)}",
  "html,body{margin:0;padding:0;background:var(--av-bg);color:var(--av-ink);font:13.5px/1.5 var(--av-font);-webkit-font-smoothing:antialiased}",
  "body{padding:20px 22px 26px}",
  "h1,h2,h3,h4{margin:0;font-weight:630;letter-spacing:-.02em;line-height:1.25;color:var(--av-ink)}",
  "h1{font-size:1.18rem}h2{font-size:.98rem}h3{font-size:.86rem}p{margin:0}",
  "code,pre{font-family:var(--av-mono);font-size:.84em}small,.muted,.sp-subtitle{color:var(--av-muted);font-size:.79rem;line-height:1.4}",
  "hr{border:0;border-top:1px solid var(--av-border);margin:4px 0}",
  "svg,canvas,img{max-width:100%;height:auto;display:block}",
  ".sp-root{container-type:inline-size;max-width:960px;margin:0 auto;display:flex;flex-direction:column;gap:14px}",
  ".sp-header{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-bottom:12px;border-bottom:1px solid var(--av-border)}",
  ".sp-header-copy{display:flex;flex-direction:column;gap:2px;min-width:0}",
  ".card,.kpi,.sp-svg-stage{background:var(--av-surface);border:1px solid var(--av-border);border-radius:var(--av-radius,14px);box-shadow:0 1px 2px rgba(14,17,19,.03),0 8px 22px -14px rgba(14,17,19,.08)}",
  "html[data-av-theme='dark'] .card,html[data-av-theme='dark'] .kpi,html[data-av-theme='dark'] .sp-svg-stage{box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 10px 26px -14px rgba(0,0,0,.48)}",
  ".card{padding:16px 18px;display:flex;flex-direction:column;gap:12px;min-width:0}",
  ".sp-root .card .av-card{border:0;box-shadow:none;padding:0;margin:0;background:transparent}",
  ".well,.controls{background:var(--av-well);border:1px solid var(--av-border);border-radius:13px;padding:15px 16px;display:flex;flex-direction:column;gap:14px;min-width:0}",
  ".split{display:grid;gap:14px;grid-template-columns:minmax(230px,285px) minmax(0,1fr);align-items:start}",
  "@container (max-width:620px){.split{grid-template-columns:1fr}}",
  ".grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}",
  ".kpis{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(122px,1fr))}",
  ".row,.between{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.between{justify-content:space-between}",
  ".stack{display:flex;flex-direction:column;gap:12px;min-width:0}",
  ".kpi{display:flex;flex-direction:column;gap:4px;border-radius:12px;padding:13px 15px;min-width:0}",
  ".kpi.is-hero{background:color-mix(in srgb,var(--av-s1,#2a626b) 7%,var(--av-surface));border-color:color-mix(in srgb,var(--av-s1,#2a626b) 24%,var(--av-border))}",
  ".kpi.is-hero .kpi-value{color:var(--av-s1,#2a626b)}",
  ".kpi-label{display:block;font-size:.73rem;color:var(--av-muted);font-weight:500;line-height:1.25}",
  ".kpi-value{display:block;font-size:1.48rem;font-weight:660;letter-spacing:-.025em;font-variant-numeric:tabular-nums;line-height:1.15;color:var(--av-ink)}",
  ".kpi-sub{display:block;font-size:.73rem;color:var(--av-muted);font-variant-numeric:tabular-nums}",
  ".pill,.badge{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font-size:.73rem;font-weight:500;background:var(--av-well);color:var(--av-ink);border:1px solid var(--av-border)}",
  ".badge.is-accent{background:color-mix(in srgb,var(--av-s1,#2a626b) 12%,transparent);color:var(--av-s1,#2a626b);border-color:transparent}",
  ".badge.is-positive{background:var(--av-positive-bg);color:var(--av-positive);border-color:transparent}",
  ".badge.is-warning{background:var(--av-warning-bg);color:var(--av-warning);border-color:transparent}",
  ".badge.is-negative{background:var(--av-negative-bg);color:var(--av-negative);border-color:transparent}",
  ".seg{display:inline-flex;align-items:center;gap:2px;padding:3px;border-radius:10px;background:var(--av-fill);border:1px solid var(--av-border)}",
  ".seg button{min-height:26px;height:auto;padding:4px 10px;border:0;border-radius:7px;background:transparent;color:var(--av-muted);font-size:.75rem;line-height:1.2;font-weight:500;box-shadow:none}",
  ".seg button:hover{background:transparent;color:var(--av-ink)}",
  ".seg button.is-active,.seg button[aria-pressed='true']{background:var(--av-surface);color:var(--av-ink);font-weight:600;box-shadow:0 1px 2px rgba(0,0,0,.09)}",
  "button,.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 12px;border-radius:8px;border:1px solid var(--av-border);background:var(--av-surface);color:var(--av-ink);font:500 .78rem/1 var(--av-font);cursor:pointer;transition:background .12s,border-color .12s,color .12s}",
  "button:hover,.btn:hover{background:var(--av-fill)}",
  "button:focus-visible,.btn:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid color-mix(in srgb,var(--av-s1,#2a626b) 45%,transparent);outline-offset:1px}",
  ".btn-primary,button.primary{background:var(--av-s1,#2a626b);color:var(--av-s1-ink,#fff);border-color:transparent}",
  ".btn-primary:hover,button.primary:hover{filter:brightness(1.06)}",
  ".control,.field{display:flex;flex-direction:column;gap:7px}",
  ".control-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}",
  ".control-val{font-family:var(--av-mono);font-size:.8rem;font-weight:600;color:var(--av-ink);font-variant-numeric:tabular-nums}",
  "label{font-size:.77rem;font-weight:500;color:var(--av-muted);display:inline-flex;align-items:center;gap:5px}",
  "input[type=text],input[type=number],select{height:32px;padding:0 10px;border-radius:8px;border:1px solid var(--av-border);background:var(--av-surface);color:var(--av-ink);font:inherit}",
  "input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:5px;border-radius:999px;background:linear-gradient(to right,var(--av-s1,#2a626b) 0%,var(--av-s1,#2a626b) var(--sp-pct,0%),var(--av-border) var(--sp-pct,0%),var(--av-border) 100%);outline:none;cursor:pointer}",
  "input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:16px;height:16px;border-radius:50%;background:var(--av-surface);border:2.5px solid var(--av-s1,#2a626b);box-shadow:0 1px 3px rgba(0,0,0,.18);transition:transform .12s,box-shadow .12s}",
  "input[type=range]:hover::-webkit-slider-thumb,input[type=range]:active::-webkit-slider-thumb{transform:scale(1.08);box-shadow:0 0 0 4px color-mix(in srgb,var(--av-s1,#2a626b) 18%,transparent),0 1px 3px rgba(0,0,0,.22)}",
  "input[type=range]::-moz-range-thumb{width:16px;height:16px;border-radius:50%;background:var(--av-surface);border:2.5px solid var(--av-s1,#2a626b);box-shadow:0 1px 3px rgba(0,0,0,.18)}",
  "table{width:100%;border-collapse:collapse;font-size:.81rem;font-variant-numeric:tabular-nums}th,td{padding:8px 10px;border-bottom:1px solid var(--av-border);text-align:left}th{font-size:.73rem;color:var(--av-muted);font-weight:600}",
  ".sp-switch{position:relative;width:36px;height:20px;padding:0;border-radius:999px;background:var(--av-border);border:1px solid var(--av-border);flex:0 0 auto}.sp-switch::after{content:'';position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--av-surface);box-shadow:0 1px 2px rgba(0,0,0,.2);transition:transform .14s}.sp-switch[aria-checked='true']{background:var(--av-s1,#2a626b);border-color:transparent}.sp-switch[aria-checked='true']::after{transform:translateX(16px)}",
  ".sp-svg-stage{display:flex;align-items:center;justify-content:center;width:100%;min-height:140px;padding:18px}.sp-svg-stage>svg{width:100%;max-height:76vh;height:auto}.sp-svg-stage svg text:not([fill]){fill:var(--av-ink)}",
].join("");

const EXTERNAL_ASSET_RE =
  /(?:<(?:script|img|iframe|object|embed|audio|video|source|link|image|use)\b[^>]*\b(?:src|href|xlink:href|srcset)\s*=\s*(?:["']?\s*(?:https?:)?\/\/)|@import\s+(?:url\(\s*)?["']?(?:https?:)?\/\/|url\(\s*["']?(?:https?:)?\/\/|\bimport\s+[^;\n]*\bfrom\s+["'](?:https?:)?\/\/|<link\b[^>]*\brel\s*=\s*["']?(?:dns-prefetch|preconnect|prefetch)\b)/i;

const FORBIDDEN_NAV_RE =
  /(?:<meta\b[^>]*\bhttp-equiv\s*=\s*["']?refresh\b|<base\b|<form\b[^>]*\baction\s*=)/i;

const RAW_CANVAS_FENCE_RE = /(?:`{3,}|~{3,})\s*(?:canvas|viz|chart)\b/i;

function stripScriptAndStyleBodies(html: string, keepTag: string): string {
  // Remove contents of non-target raw-text tags so `<svg>` inside JS string literals doesn't skew balance counts.
  let out = html;
  if (keepTag !== "script") {
    out = out.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "");
  }
  if (keepTag !== "style") {
    out = out.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "");
  }
  return out;
}

function countTagBalance(html: string, tag: string): number {
  const scan = stripScriptAndStyleBodies(html, tag);
  const openRe = new RegExp(`<${tag}\\b[^>]*>`, "gi");
  const closeRe = new RegExp(`</${tag}\\s*>`, "gi");
  let opens = 0;
  let m: RegExpExecArray | null;
  while ((m = openRe.exec(scan)) !== null) {
    if (!m[0].endsWith("/>")) opens++;
  }
  // Catch truncated unclosed opening tag at EOF like `<svg viewBox="0 0 100 100`
  const truncatedRe = new RegExp(`<${tag}\\b[^>]*$`, "i");
  if (truncatedRe.test(scan)) opens++;
  const closes = (scan.match(closeRe) || []).length;
  return opens - closes;
}

/**
 * Validate a Scratchpad payload before rendering/persisting so small models get
 * immediate, actionable feedback and zero silent blank iframes.
 */
export function validateScratchpad(spec: ScratchpadSpec): ScratchpadValidationResult {
  const issues: ValidationIssue[] = [];
  const kind: ScratchpadKind =
    spec.kind === "svg" || spec.kind === "canvas" || spec.kind === "app" ? spec.kind : "html";
  const content = String(spec.content ?? "").trim();

  if (!content) {
    issues.push({ line: 1, severity: "error", message: "Scratchpad content is empty." });
    return { valid: false, kind, issues };
  }

  if (kind === "canvas") {
    const res = validateViz(content);
    return { valid: res.valid, kind, issues: res.issues };
  }

  if (EXTERNAL_ASSET_RE.test(content)) {
    issues.push({
      line: 1,
      severity: "error",
      message: "External http(s) assets are blocked offline. Use inline JS/CSS, var(--av-*), or window.AntCanvas.",
    });
  }

  if (FORBIDDEN_NAV_RE.test(content)) {
    issues.push({
      line: 1,
      severity: "error",
      message: "Redirects (<meta refresh>, <base>, <form action>) are blocked in Scratchpad.",
    });
  }

  if (kind === "app") {
    const appRes = validateAppSpec(content, spec.title || "");
    issues.push(...appRes.issues);
    return { valid: !issues.some((i) => i.severity === "error"), kind, issues };
  }

  if (kind === "html" && RAW_CANVAS_FENCE_RE.test(content)) {
    issues.push({
      line: 1,
      severity: "error",
      message: "Raw ```canvas fences do not render in kind='html'. Use kind='canvas' or window.AntCanvas.bar(...).",
    });
  }

  if (kind === "svg") {
    if (!/<svg\b/i.test(content)) {
      issues.push({ line: 1, severity: "error", message: "SVG scratchpad must contain an <svg> root element." });
    } else if (countTagBalance(content, "svg") > 0) {
      issues.push({ line: 1, severity: "error", message: "Unclosed <svg> tag (output may be truncated)." });
    }
  } else {
    if (countTagBalance(content, "script") > 0) {
      issues.push({ line: 1, severity: "error", message: "Unclosed <script> tag in HTML scratchpad." });
    } else {
      // Syntax-check inline <script> blocks without executing code so small-model JS typos
      // fail fast before opening a broken widget.
      const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
      let sm: RegExpExecArray | null;
      while ((sm = scriptRe.exec(content)) !== null) {
        const attrs = sm[1] || "";
        const typeM = attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i);
        const mime = (typeM ? typeM[1] : "").toLowerCase();
        if (mime && mime !== "text/javascript" && mime !== "application/javascript" && mime !== "module") {
          continue;
        }
        const body = (sm[2] || "").trim();
        if (!body) continue;
        if (mime === "module" && /\b(?:import|export|await)\b/.test(body)) continue;
        try {
          new Function(body);
        } catch (err) {
          if (err instanceof SyntaxError) {
            issues.push({
              line: 1,
              severity: "error",
              message: `JavaScript syntax error in <script>: ${err.message}`,
            });
          }
        }
      }
    }
    if (countTagBalance(content, "style") > 0) {
      issues.push({ line: 1, severity: "error", message: "Unclosed <style> tag in HTML scratchpad." });
    }
  }

  const valid = !issues.some((i) => i.severity === "error");
  return { valid, kind, issues };
}

/**
 * Auto-heal common small-model SVG omissions (missing xmlns or viewBox) so
 * responsive scaling and PNG/SVG export always work cleanly.
 */
export function normalizeScratchpadSvg(rawSvg: string): string {
  let svg = String(rawSvg || "").trim();
  const openMatch = svg.match(/<svg\b([^>]*)>/i);
  if (!openMatch) return svg;

  const selfClosing = /\/\s*$/.test(openMatch[1]);
  let attrs = selfClosing ? openMatch[1].replace(/\/\s*$/, "") : openMatch[1];
  if (!/\bxmlns\s*=/i.test(attrs)) {
    attrs += ' xmlns="http://www.w3.org/2000/svg"';
  }
  if (!/\bviewBox\s*=/i.test(attrs)) {
    // Only synthesize viewBox from absolute numeric/px dimensions, never percentages like width="100%"
    const wM = attrs.match(/\bwidth\s*=\s*["']?(\d+(?:\.\d+)?)(?:px)?(?=["'\s/>]|$)/i);
    const hM = attrs.match(/\bheight\s*=\s*["']?(\d+(?:\.\d+)?)(?:px)?(?=["'\s/>]|$)/i);
    const w = wM ? Number(wM[1]) : 720;
    const h = hM ? Number(hM[1]) : 420;
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      attrs += ` viewBox="0 0 ${w} ${h}"`;
    }
  }
  svg = svg.replace(openMatch[0], () => `<svg${attrs}${selfClosing ? "/>" : ">"}`);
  return svg;
}

/**
 * Apply one or more incremental `old_string` -> `new_string` patches to an
 * existing scratchpad with whitespace-tolerant fallback matching so follow-up
 * tweaks cost ~40 tokens instead of regenerating the full sketch.
 */
export function patchScratchpadContent(source: string, edits: ScratchpadEdit[]): ScratchpadPatchResult {
  const original = String(source ?? "").replace(/\r\n/g, "\n");
  let current = original;
  let applied = 0;

  for (let i = 0; i < edits.length; i++) {
    const oldStr = String(edits[i]?.old_string ?? "").replace(/\r\n/g, "\n");
    const newStr = String(edits[i]?.new_string ?? "").replace(/\r\n/g, "\n");
    if (!oldStr) {
      return { ok: false, content: original, applied: 0, error: `Edit ${i + 1}: old_string must not be empty.` };
    }

    // 1. Exact match
    const exactIdx = current.indexOf(oldStr);
    if (exactIdx !== -1) {
      if (current.indexOf(oldStr, exactIdx + 1) !== -1) {
        return {
          ok: false,
          content: original,
          applied: 0,
          error: `Edit ${i + 1}: old_string matched multiple places. Include one more line of surrounding context.`,
        };
      }
      current = current.slice(0, exactIdx) + newStr + current.slice(exactIdx + oldStr.length);
      applied++;
      continue;
    }

    // 2. Line-trimmed match fallback (tolerates indentation drift & outer blank lines)
    const srcLines = current.split("\n");
    const findLineMatches = (needles: string[], norm: (s: string) => string): number[] => {
      const hits: number[] = [];
      if (!needles.length || needles.length > srcLines.length) return hits;
      for (let r = 0; r <= srcLines.length - needles.length; r++) {
        let ok = true;
        for (let k = 0; k < needles.length; k++) {
          if (norm(srcLines[r + k]) !== needles[k]) {
            ok = false;
            break;
          }
        }
        if (ok) hits.push(r);
      }
      return hits;
    };

    const rawTrimmedNeedles = oldStr.split("\n").map((l) => l.trim());
    let activeNeedleCount = rawTrimmedNeedles.length;
    let matches = findLineMatches(rawTrimmedNeedles, (s) => s.trim());

    // 2b. Retry without stray leading/trailing blank lines on old_string
    if (matches.length === 0) {
      const trimmedEdgeStr = oldStr.replace(/^\n+|\n+$/g, "");
      if (trimmedEdgeStr && trimmedEdgeStr !== oldStr) {
        const edgeNeedles = trimmedEdgeStr.split("\n").map((l) => l.trim());
        const edgeHits = findLineMatches(edgeNeedles, (s) => s.trim());
        if (edgeHits.length > 0) {
          matches = edgeHits;
          activeNeedleCount = edgeNeedles.length;
        }
      }
    }

    // 3. Collapsed-whitespace & quote-tolerant unique match fallback for 4B models
    if (matches.length === 0) {
      const fuzzyNorm = (s: string) => s.trim().replace(/\s+/g, " ").replace(/'/g, '"');
      const fuzzyNeedles = oldStr.replace(/^\n+|\n+$/g, "").split("\n").map(fuzzyNorm);
      const fuzzyHits = findLineMatches(fuzzyNeedles, fuzzyNorm);
      if (fuzzyHits.length === 1) {
        matches = fuzzyHits;
        activeNeedleCount = fuzzyNeedles.length;
      }
    }

    if (matches.length === 1) {
      const start = matches[0];
      srcLines.splice(start, activeNeedleCount, ...newStr.split("\n"));
      current = srcLines.join("\n");
      applied++;
      continue;
    }

    // Include closest existing lines when a patch misses so small models can self-correct cleanly.
    let hint = "";
    if (matches.length === 0) {
      const words = oldStr
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, " ")
        .trim()
        .split(/\s+/)
        .filter((w) => w.length >= 3);
      if (words.length > 0) {
        let bestIdx = -1;
        let bestScore = 0;
        for (let r = 0; r < srcLines.length; r++) {
          const low = srcLines[r].toLowerCase();
          let score = 0;
          for (const w of words) if (low.includes(w)) score++;
          if (score > bestScore) {
            bestScore = score;
            bestIdx = r;
          }
        }
        if (bestIdx >= 0 && bestScore >= 1) {
          const lo = Math.max(0, bestIdx - 1);
          const hi = Math.min(srcLines.length - 1, bestIdx + 1);
          const snippet = srcLines
            .slice(lo, hi + 1)
            .map((l, off) => `L${lo + off + 1}: ${l.slice(0, 120)}`)
            .join("\n");
          hint = ` Closest lines:\n${snippet}`;
        }
      }
    }

    return {
      ok: false,
      content: original,
      applied: 0,
      error:
        matches.length > 1
          ? `Edit ${i + 1}: old_string matched ${matches.length} blocks after trimming whitespace. Add surrounding context.`
          : `Edit ${i + 1}: old_string not found in current scratchpad.${hint}`,
    };
  }

  return { ok: true, content: current, applied };
}

function buildBridgeScript(theme: ResolvedTheme): string {
  const initialTheme = JSON.stringify({
    isDark: theme.isDark,
    palette: theme.palette,
    bg: theme.bg,
    surface: theme.surface,
    ink: theme.ink,
    muted: theme.muted,
    accent: theme.accent,
    positive: theme.positive,
    negative: theme.negative,
    warning: theme.warning,
    series: theme.series,
  }).replace(/</g, "\\u003c");

  return [
    `(function(){var L=[],T=${initialTheme},H=0;`,
    `function P(m){try{if(parent&&parent!==window)parent.postMessage(m,"*");}catch(e){}try{var w=window.webkit&&window.webkit.messageHandlers&&window.webkit.messageHandlers.antCanvas;if(w){var a=m.type==="av-resize"?"resize":m.type==="av-png"?"png":m.type==="av-svg"?"svg":m.type==="av-runtime-error"?"runtime-error":(m.action||m.type||"event");w.postMessage(Object.assign({action:a},m));}}catch(e){}}`,
    `function S(){var p=document.querySelector("svg.av-svg,.sp-svg-stage>svg");if(p)return p;var b=null,ba=0;document.querySelectorAll("svg").forEach(function(s){if(s.getAttribute("aria-hidden")==="true")return;var r=s.getBoundingClientRect(),a=(r.width||0)*(r.height||0);if(r.width>=36&&r.height>=36&&a>ba){b=s;ba=a;}});return b;}`,
    `function R(s){var cs=getComputedStyle(document.documentElement),c=s.cloneNode(true);c.setAttribute("xmlns","http://www.w3.org/2000/svg");var r=s.getBoundingClientRect(),vb=(s.getAttribute("viewBox")||"").trim().split(/\\s+/).map(Number);var w=(vb.length===4&&vb[2]>0)?vb[2]:Math.max(320,Math.round(r.width||720)),h=(vb.length===4&&vb[3]>0)?vb[3]:Math.max(180,Math.round(r.height||420));c.setAttribute("width",String(w));c.setAttribute("height",String(h));var rp=function(v){return v.replace(/var\\((--av-[a-z0-9-]+)\\)/gi,function(_,n){return cs.getPropertyValue(n).trim()||"#1c525d";});};c.querySelectorAll("*").forEach(function(n){["fill","stroke","stop-color","style"].forEach(function(a){var v=n.getAttribute(a);if(v&&v.indexOf("var(")!==-1)n.setAttribute(a,rp(v));});});var css=document.getElementById("ant-canvas-css")||document.getElementById("ant-canvas-style");if(css&&s.classList.contains("av-svg")){var st=document.createElementNS("http://www.w3.org/2000/svg","style");st.textContent=rp(css.textContent||"");c.insertBefore(st,c.firstChild);}var bg=cs.getPropertyValue("--av-surface").trim()||cs.getPropertyValue("--av-bg").trim()||"#fbfaf4",br=document.createElementNS("http://www.w3.org/2000/svg","rect");br.setAttribute("x","0");br.setAttribute("y","0");br.setAttribute("width","100%");br.setAttribute("height","100%");br.setAttribute("fill",bg);c.insertBefore(br,c.firstChild);return{svg:new XMLSerializer().serializeToString(c),w:w,h:h};}`,
    `function Z(t,w,h,cb){var k=2,c=document.createElement("canvas");c.width=Math.round(w*k);c.height=Math.round(h*k);var x=c.getContext("2d");if(!x){cb(null);return;}var img=new Image(),u=URL.createObjectURL(new Blob([t],{type:"image/svg+xml;charset=utf-8"}));img.onload=function(){x.scale(k,k);x.drawImage(img,0,0,w,h);URL.revokeObjectURL(u);try{cb(c.toDataURL("image/png"));}catch(e){cb(null);}};img.onerror=function(){URL.revokeObjectURL(u);cb(null);};img.src=u;}`,
    `function CP(id,cb){var done=function(d){if(cb)cb(d);if(id!==null)P({type:"av-png",requestId:id,dataUrl:d});};var c=document.querySelector("canvas");if(c&&c.width>0&&c.height>0){try{done(c.toDataURL("image/png"));return;}catch(e){}}var s=S();if(s&&!document.querySelector(".sp-root .card,.sp-root input,.sp-root button:not(.av-btn)")){var r=R(s);Z(r.svg,r.w,r.h,done);return;}var rt=document.querySelector(".sp-root")||document.body,rc=rt?rt.getBoundingClientRect():{width:720,height:480},w=Math.max(400,Math.round(Math.max(rc.width+40,document.documentElement.clientWidth||720))),h=Math.max(240,Math.min(1800,Math.round(rc.height+48))),cl=rt.cloneNode(true);cl.querySelectorAll("script").forEach(function(e){e.remove();});var oi=rt.querySelectorAll("input,select,textarea"),ci=cl.querySelectorAll("input,select,textarea");for(var i=0;i<oi.length&&i<ci.length;i++){if(oi[i].tagName==="INPUT"){ci[i].setAttribute("value",oi[i].value);if(oi[i].checked)ci[i].setAttribute("checked","checked");}}var st=Array.from(document.querySelectorAll("style")).map(function(e){return(e.textContent||"").replace(/\\]\\]>/g,"]]]]><![CDATA[>");}).join("\\n"),rs=document.documentElement.getAttribute("style")||"",xh=new XMLSerializer().serializeToString(cl);var fo='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="'+rs.replace(/"/g,"&quot;")+';background:var(--av-bg);color:var(--av-ink);padding:18px 20px 24px"><style><![CDATA['+st+']]></style>'+xh+'</div></foreignObject></svg>';Z(fo,w,h,function(d){if(d){done(d);return;}if(s){var r2=R(s);Z(r2.svg,r2.w,r2.h,done);return;}done(null);});}`,
    `function CS(id){var s=S(),o=s?R(s).svg:null;if(id!==null)P({type:"av-svg",requestId:id,svg:o});return o;}`,
    `function RH(){var rt=document.querySelector(".sp-root")||document.body;if(!rt)return;var rc=rt.getBoundingClientRect(),pd=0;if(rt!==document.body&&document.body){var cs=getComputedStyle(document.body);pd=(parseFloat(cs.paddingTop)||0)+(parseFloat(cs.paddingBottom)||0);}var h=Math.ceil(Math.max(80,rc.height+pd));if(h!==H){H=h;P({type:"av-resize",height:h});}}`,
    `window.AntSketch={theme:function(){return T;},onThemeChange:function(f){if(typeof f==="function")L.push(f);},el:function(s){return document.querySelector(s);},reportHeight:RH,capturePng:function(cb){CP(null,cb);},captureSvg:function(){return CS(null);}};`,
    `addEventListener("error",function(e){P({type:"av-runtime-error",message:String(e.message||"Script error").slice(0,240),line:e.lineno||0,col:e.colno||0});});`,
    `addEventListener("unhandledrejection",function(e){var r=e.reason;P({type:"av-runtime-error",message:String((r&&r.message)||r||"Unhandled promise rejection").slice(0,240),line:0,col:0});});`,
    `addEventListener("message",function(e){var d=e.data;if(!d||typeof d!=="object")return;if(d.type==="av-theme"){if(typeof d.cssVars==="string")document.documentElement.setAttribute("style",d.cssVars);document.documentElement.dataset.avTheme=d.isDark?"dark":"light";document.documentElement.dataset.theme=d.isDark?"dark":"light";if(d.palette)document.documentElement.dataset.avPalette=d.palette;if(d.theme)T=Object.assign({},T,d.theme);document.querySelectorAll("[data-av-root]").forEach(function(el){if(typeof d.cssVars==="string")el.setAttribute("style",d.cssVars);el.dataset.avTheme=d.isDark?"dark":"light";});L.forEach(function(f){try{f(T);}catch(x){}});}else if(d.type==="av-capture-png"){CP(d.requestId||"");}else if(d.type==="av-capture-svg"){CS(d.requestId||"");}});`,
    `function UR(r){var mn=parseFloat(r.min||"0"),mx=parseFloat(r.max===""?"100":r.max),v=parseFloat(r.value||"0"),p=mx>mn?Math.max(0,Math.min(100,(v-mn)/(mx-mn)*100)):0;r.style.setProperty("--sp-pct",p.toFixed(2)+"%");}`,
    `function AR(){document.querySelectorAll('input[type="range"]').forEach(UR);}`,
    `document.addEventListener("input",function(e){if(e.target&&e.target.type==="range")UR(e.target);},true);`,
    `document.addEventListener("change",function(e){if(e.target&&e.target.type==="range")UR(e.target);},true);`,
    `document.addEventListener("click",function(){setTimeout(AR,0);},true);`,
    `function GO(){AR();if(typeof ResizeObserver!=="undefined"){var t=document.querySelector(".sp-root")||document.body;if(t)new ResizeObserver(RH).observe(t);}RH();setTimeout(function(){AR();RH();},60);}`,
    `if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",GO,{once:true});else GO();`,
    `addEventListener("load",function(){AR();RH();});})();`,
  ].join("");
}

const LT = String.fromCharCode(60);
const CLOSE_SCRIPT_TAG = `${LT}/script>`;
const CLOSE_SCRIPT_RE = new RegExp(`${LT}\\/script`, "gi");
const CLOSE_STYLE_RE = new RegExp(`${LT}\\/style`, "gi");

/**
 * Unwrap an optional full HTML document into `{ headExtras, bodyHtml }` so our
 * strict CSP prologue is ALWAYS emitted first in the real `<head>`, immune to
 * `<!-- <head> -->` or `<style><head></style>` regex-injection CSP bypasses.
 */
function unwrapHtmlDocument(raw: string): { headExtras: string; bodyHtml: string } {
  const cleaned = raw.replace(/^\s*<!doctype\b[^>]*>/i, "").trim();
  if (!/<(?:html|head|body)\b/i.test(cleaned)) {
    return { headExtras: "", bodyHtml: cleaned };
  }
  // Extract `<style>` blocks from `<head>` (after stripping comments) while stripping untrusted `<meta>`/`<base>`/`<link>` tags.
  let headExtras = "";
  const headMatch = cleaned.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i);
  if (headMatch) {
    const headBody = headMatch[1].replace(/<!--[\s\S]*?-->/g, "");
    const styles = headBody.match(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi);
    if (styles) headExtras = styles.join("\n");
  }
  const bodyMatch = cleaned.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i);
  if (bodyMatch) {
    return { headExtras, bodyHtml: bodyMatch[1].trim() };
  }
  // Strip outer document wrapper tags while preserving body content.
  const stripped = cleaned
    .replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, "")
    .replace(/<\/?(?:html|head|body)\b[^>]*>/gi, "")
    .trim();
  return { headExtras, bodyHtml: stripped };
}

/**
 * Compile a Scratchpad spec (`html`, `svg`, or `canvas`) into a self-contained,
 * strict-CSP offline HTML document ready for a sandboxed iframe, WKWebView, or
 * standalone `.html` download.
 */
export function buildScratchpadHtml(spec: ScratchpadSpec, opts: ScratchpadBuildOptions = {}): string {
  const cascade: Array<ThemeInput | undefined> = [...(opts.themeCascade || []), opts.theme];
  const theme = resolveTheme(cascade, Boolean(opts.preferDark));
  const cssVars = themeToCssVars(theme);
  const darkAttr = theme.isDark ? "dark" : "light";
  const safeTitle = esc(spec.title || "Scratchpad");
  const kind: ScratchpadKind =
    spec.kind === "svg" || spec.kind === "canvas" || spec.kind === "app" ? spec.kind : "html";
  const raw = String(spec.content ?? "").trim();

  const canvasScriptSrcRe = new RegExp(
    `${LT}script\\b[^>]*\\bsrc=["'][^"']*ant-canvas(?:\\.bundle|\\.iife)?\\.js["'][^>]*>\\s*${LT}\\/script>`,
    "gi"
  );
  const needsCanvas =
    Boolean(opts.includeCanvas) ||
    kind === "canvas" ||
    kind === "app" ||
    /\bAntCanvas\b/.test(raw) ||
    canvasScriptSrcRe.test(raw);
  canvasScriptSrcRe.lastIndex = 0;

  const safeBundle =
    needsCanvas && opts.bundleJs
      ? `<script>${opts.bundleJs.replace(CLOSE_SCRIPT_RE, "<\\" + "/script")}${CLOSE_SCRIPT_TAG}`
      : "";
  // Avoid injecting duplicate CSS when bundleJs already embeds #ant-canvas-style.
  const bundleEmbedsCss = Boolean(safeBundle && opts.bundleJs && opts.bundleJs.includes("ant-canvas-style"));
  const safeCss =
    !bundleEmbedsCss && opts.cssText
      ? `<style id="ant-canvas-css">${opts.cssText.replace(CLOSE_STYLE_RE, "<\\" + "/style")}</style>`
      : "";
  const bridgeScript = `<script>${buildBridgeScript(theme).replace(CLOSE_SCRIPT_RE, "<\\" + "/script")}${CLOSE_SCRIPT_TAG}`;
  const headInject =
    `<meta http-equiv="Content-Security-Policy" content="${STRICT_CSP}">` +
    `<meta name="color-scheme" content="${darkAttr}">` +
    `<style id="av-scratchpad-kit">:root{${cssVars}}${SCRATCHPAD_KIT_CSS}</style>` +
    safeCss +
    safeBundle +
    bridgeScript;

  const wrapShell = (body: string, headExtra = "") =>
    `<!doctype html><html lang="en" data-theme="${darkAttr}" data-av-theme="${darkAttr}" data-av-palette="${escAttr(theme.palette)}" style="${escAttr(cssVars)}">` +
    `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title>${headInject}${headExtra}</head>` +
    `<body>${body}</body></html>`;

  if (kind === "svg") {
    return wrapShell(`<div class="sp-root"><div class="sp-svg-stage">${normalizeScratchpadSvg(raw)}</div></div>`);
  }

  if (kind === "canvas") {
    const blockJson = JSON.stringify(raw).replace(/</g, "\\u003c");
    const themeJson = JSON.stringify(opts.theme || { preset: darkAttr, palette: theme.palette }).replace(/</g, "\\u003c");
    const mountScript = `<script>(function(){var h=document.getElementById("sp-canvas-host"),W=0;function M(){if(!window.AntCanvas||!h)return;var c=Math.round(h.clientWidth||document.documentElement.clientWidth||0),w=c>120?Math.max(270,Math.min(760,c-36)):0;if(W>0&&Math.abs(w-W)<24)return;W=w;var o={theme:${themeJson},inheritTheme:true};if(w>0)o.width=w;AntCanvas.mountCanvas(h,${blockJson},o);if(window.AntSketch)AntSketch.reportHeight();}M();if(typeof ResizeObserver!=="undefined"&&h)new ResizeObserver(M).observe(h);})();${CLOSE_SCRIPT_TAG}`;
    return wrapShell(`<div class="sp-root"><div id="sp-canvas-host"></div></div>${mountScript}`);
  }

  if (kind === "app") {
    return wrapShell(buildAppRuntimeHtml(raw, spec.title || ""));
  }

  // kind === "html": ALWAYS emit our strict-CSP prologue first, unwrapping full docs safely.
  const { headExtras, bodyHtml } = unwrapHtmlDocument(raw.replace(canvasScriptSrcRe, ""));
  return wrapShell(`<div class="sp-root">${bodyHtml}</div>`, headExtras);
}
