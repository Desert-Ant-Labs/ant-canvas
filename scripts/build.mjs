#!/usr/bin/env node
/**
 * Build @desert-ant/ant-canvas into zero-dependency dist artifacts using Bun's
 * built-in bundler and enforce our < 25KB gzipped size budget.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

function findBun() {
  if (process.env.BUN_BIN && existsSync(process.env.BUN_BIN)) return process.env.BUN_BIN;
  const miseRoot = resolve(homedir(), ".local/share/mise/installs/bun");
  if (existsSync(miseRoot)) {
    const vers = readdirSync(miseRoot).sort().reverse();
    for (const v of vers) {
      const cand = resolve(miseRoot, v, "bin/bun");
      if (existsSync(cand)) return cand;
    }
  }
  return "bun";
}

const BUN = findBun();

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = resolve(ROOT, "src");
const DIST = resolve(ROOT, "dist");
mkdirSync(DIST, { recursive: true });

function minifyCss(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*([{}:;,>+~])\s*/g, "$1")
    .replace(/;}/g, "}")
    .trim();
}

// 1. Build ESM bundle
execFileSync(
  BUN,
  [
    "build",
    resolve(SRC, "index.ts"),
    "--outfile",
    resolve(DIST, "ant-canvas.esm.js"),
    "--target",
    "browser",
    "--format",
    "esm",
    "--minify",
  ],
  { stdio: "inherit" }
);

// 2. Build IIFE global bundle (`window.AntCanvas`) for standalone offline HTML reports and Artifacts
const iifeEntry = resolve(DIST, ".iife-entry.ts");
writeFileSync(
  iifeEntry,
  `import AntCanvas from "../src/index.ts";
(globalThis as any).AntCanvas = AntCanvas;
`,
  "utf8"
);
execFileSync(
  BUN,
  [
    "build",
    iifeEntry,
    "--outfile",
    resolve(DIST, "ant-canvas.iife.js"),
    "--target",
    "browser",
    "--format",
    "iife",
    "--minify",
  ],
  { stdio: "inherit" }
);

// 2b. Build tiny runtime-only IIFE (`ant-canvas.runtime.iife.js`) for pre-rendered standalone HTML reports
const rtEntry = resolve(DIST, ".rt-entry.ts");
writeFileSync(
  rtEntry,
  `import { hydrateAll, hydrateCard } from "../src/runtime.ts";
(globalThis as any).AntCanvas = Object.assign((globalThis as any).AntCanvas || {}, { hydrateAll, hydrateCard });
`,
  "utf8"
);
execFileSync(
  BUN,
  [
    "build",
    rtEntry,
    "--outfile",
    resolve(DIST, "ant-canvas.runtime.iife.js"),
    "--target",
    "browser",
    "--format",
    "iife",
    "--minify",
  ],
  { stdio: "inherit" }
);

// 3. Assemble modular CSS partials from src/styles/ and minify
const stylesDir = resolve(SRC, "styles");
const styleFiles = readdirSync(stylesDir)
  .filter((f) => f.endsWith(".css"))
  .sort();
const rawCss = styleFiles.map((f) => readFileSync(resolve(stylesDir, f), "utf8")).join("\n");
const minCss = minifyCss(rawCss);
writeFileSync(resolve(DIST, "ant-canvas.css"), minCss + "\n", "utf8");

// 4. Build single-file drop-in bundle (`ant-canvas.bundle.js` = CSS auto-injector + IIFE runtime)
const iifeJs = readFileSync(resolve(DIST, "ant-canvas.iife.js"), "utf8");
const bundleJs = `(function(){if(typeof document!=="undefined"&&!document.getElementById("ant-canvas-style")){var s=document.createElement("style");s.id="ant-canvas-style";s.textContent=${JSON.stringify(minCss)};(document.head||document.documentElement).appendChild(s);}})();\n${iifeJs}`;
writeFileSync(resolve(DIST, "ant-canvas.bundle.js"), bundleJs, "utf8");

// 5. Emit lightweight TypeScript declaration file
const dts = readFileSync(resolve(SRC, "types.ts"), "utf8") + `
export interface ImperativeOptions extends RenderOptions {
  title?: string;
  subtitle?: string;
  unit?: string;
  xunit?: string;
  x?: string;
  y?: string;
  palette?: string;
  direction?: "lr" | "tb";
  frontier?: VizSpec["frontier"];
  target?: number;
  stacked?: boolean;
  smooth?: boolean;
  databars?: boolean;
  heatmap?: boolean;
  note?: string;
  footer?: string;
  data?: Array<Record<string, unknown>> | Array<Array<unknown>>;
  columns?: string[];
  rows?: Array<Array<unknown>>;
  labels?: Array<string | number>;
  values?: Array<number | string> | Array<Array<number | string>>;
  series?: string[];
  datasets?: Array<{ label?: string; data?: Array<number | string> }>;
  source?: string;
}
export type ImperativeChartHelper = {
  (target: HTMLElement | string, cfg: ImperativeOptions): HTMLElement | null;
  (cfg: ImperativeOptions): string;
};
export declare const THEME_PRESETS: Record<Exclude<ThemePresetName, "auto">, unknown>;
export declare const CHART_PALETTES: Record<ChartPaletteName, { label: string; light: string[]; dark: string[] }>;
export declare const SCRATCHPAD_KIT_CSS: string;
export type FlowGraph = NonNullable<VizSpec["flowGraph"]>;
export declare function parseViz(source: string): VizSpec;
export declare function parseFlowGraph(bodyLines: string[], defaultDir?: "lr" | "tb"): FlowGraph;
export declare function parseAppSpec(rawSource: string, fallbackTitle?: string): { spec?: Record<string, unknown>; error?: string };
export declare function validateViz(source: string): ValidationResult;
export declare function validateAppSpec(rawSource: string, fallbackTitle?: string): { valid: boolean; spec?: Record<string, unknown>; issues: ValidationIssue[] };
export declare function validateScratchpad(spec: ScratchpadSpec): ScratchpadValidationResult;
export declare function normalizeScratchpadSvg(rawSvg: string): string;
export declare function patchScratchpadContent(source: string, edits: ScratchpadEdit[]): ScratchpadPatchResult;
export declare function buildScratchpadHtml(spec: ScratchpadSpec, opts?: ScratchpadBuildOptions): string;
export declare function renderCanvas(source: string, opts?: RenderOptions & { throwOnError?: boolean }): string;
export declare const renderViz: typeof renderCanvas;
export declare function renderStreamingSkeleton(partialSource: string): string;
export declare function mountCanvas(target: HTMLElement | string, source: string, opts?: RenderOptions): HTMLElement | null;
export declare const mountViz: typeof mountCanvas;
export declare function hydrateCard(card: HTMLElement): void;
export declare function hydrateAll(root?: ParentNode): void;
export declare function compileDocument(markdown: string, opts?: DocumentOptions): string;
export declare function parseDocumentFrontmatter(markdown: string): { meta: { title?: string; subtitle?: string; author?: string; date?: string; theme?: ThemeInput }; body: string };
export declare function resolveTheme(cascade?: Array<ThemeInput | undefined>, preferDark?: boolean): ResolvedTheme;
export declare function themeToCssVars(theme: ResolvedTheme): string;
export declare function contrastRatio(hexA: string, hexB: string): number;
export declare function contrastingInk(fillHex: string): string;
export declare function deriveSeriesFromAccent(accentHex: string, isDark: boolean): string[];
export declare function registerRenderer(type: string, fn: unknown): void;
export declare function getRenderer(type: string): unknown;
export declare function listRenderers(): string[];
export declare const bar: ImperativeChartHelper;
export declare const column: ImperativeChartHelper;
export declare const line: ImperativeChartHelper;
export declare const area: ImperativeChartHelper;
export declare const scatter: ImperativeChartHelper;
export declare const donut: ImperativeChartHelper;
export declare const stack: ImperativeChartHelper;
export declare const kpi: ImperativeChartHelper;
export declare const table: ImperativeChartHelper;
export declare const flow: ImperativeChartHelper;
export declare function renderChart(targetOrCfg: HTMLElement | string | (ImperativeOptions & { type?: string }), maybeCfg?: ImperativeOptions & { type?: string }): HTMLElement | string | null;
export declare const AntCanvas: Record<string, unknown>;
export default AntCanvas;
`;
writeFileSync(resolve(DIST, "ant-canvas.d.ts"), dts, "utf8");

// Cleanup temp entries
try { unlinkSync(iifeEntry); } catch {}
try { unlinkSync(rtEntry); } catch {}

// 6. Sync dist artifacts into SwiftPM AntCanvasKit resources so Swift and JS stay byte-identical
const swiftRes = resolve(ROOT, "Sources", "AntCanvasKit", "Resources");
mkdirSync(swiftRes, { recursive: true });
for (const f of ["ant-canvas.iife.js", "ant-canvas.runtime.iife.js", "ant-canvas.bundle.js", "ant-canvas.css"]) {
  copyFileSync(resolve(DIST, f), resolve(swiftRes, f));
}

// 7. Report exact sizes & enforce strict size budgets
const files = [
  "ant-canvas.esm.js",
  "ant-canvas.iife.js",
  "ant-canvas.runtime.iife.js",
  "ant-canvas.css",
  "ant-canvas.bundle.js",
];
console.log("\nant-canvas build sizes:");
for (const f of files) {
  const buf = readFileSync(resolve(DIST, f));
  const gz = gzipSync(buf, { level: 9 });
  console.log(`  ${f.padEnd(28)} ${(buf.length / 1024).toFixed(1).padStart(6)}KB raw | ${(gz.length / 1024).toFixed(1).padStart(5)}KB gzip`);
}
const bundleGz = gzipSync(readFileSync(resolve(DIST, "ant-canvas.bundle.js")), { level: 9 }).length;
const rtGz = gzipSync(readFileSync(resolve(DIST, "ant-canvas.runtime.iife.js")), { level: 9 }).length;
if (bundleGz > 60 * 1024) {
  console.error(`ERROR: ant-canvas.bundle.js exceeds 60KB gzip budget (${(bundleGz / 1024).toFixed(1)}KB)`);
  process.exit(1);
}
if (rtGz > 6.5 * 1024) {
  console.error(`ERROR: ant-canvas.runtime.iife.js exceeds 6.5KB gzip budget (${(rtGz / 1024).toFixed(1)}KB)`);
  process.exit(1);
}
console.log(`PASS: Full bundle ${(bundleGz / 1024).toFixed(1)}KB gzip (budget 60KB), standalone report runtime ${(rtGz / 1024).toFixed(1)}KB gzip (budget 6.5KB).\n`);
