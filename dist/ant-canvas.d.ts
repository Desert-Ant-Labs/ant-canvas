export type VizType =
  | "kpi"
  | "bar"
  | "bars"
  | "column"
  | "columns"
  | "line"
  | "area"
  | "scatter"
  | "donut"
  | "stack"
  | "table"
  | "callout"
  | "grid"
  | "flow";

export type CanonicalVizType =
  | "kpi"
  | "bar"
  | "column"
  | "line"
  | "area"
  | "scatter"
  | "donut"
  | "stack"
  | "table"
  | "callout"
  | "grid"
  | "flow";

/** Surface mode: `light` (default Paper), `dark`, or `auto` (`paper` and `neutral` alias `light`). */
export type ThemePresetName = "light" | "dark" | "auto" | "paper" | "neutral";

export type ChartPaletteName = "editorial" | "focus" | "sage" | "slate" | "terracotta" | "mono";

export interface ThemeInput {
  preset?: ThemePresetName;
  palette?: ChartPaletteName;
  font?: string;
  mono?: string;
  bg?: string;
  surface?: string;
  border?: string;
  grid?: string;
  ink?: string;
  muted?: string;
  accent?: string;
  positive?: string;
  negative?: string;
  warning?: string;
  /** Semantic communicative series roles: primary (s1), secondary (s2), tertiary (s3), and muted others (s4..s9). */
  primary?: string;
  secondary?: string;
  tertiary?: string;
  others?: string[];
  series?: string[];
  radius?: number;
  footer?: string;
  fontFiles?: Array<{ family: string; weight?: string; style?: string; dataUrl: string }>;
}

export interface ResolvedTheme {
  preset: ThemePresetName;
  palette: ChartPaletteName;
  isDark: boolean;
  font: string;
  mono: string;
  bg: string;
  surface: string;
  border: string;
  grid: string;
  ink: string;
  muted: string;
  accent: string;
  accentSoft: string;
  inkOnAccent: string;
  positive: string;
  positiveBg: string;
  negative: string;
  negativeBg: string;
  warning: string;
  warningBg: string;
  /** Ordered communicative series: [primary, secondary, tertiary, other1..other6]. */
  series: string[];
  seriesInk: string[];
  radius: number;
  footer: string;
  fontFiles: Array<{ family: string; weight?: string; style?: string; dataUrl: string }>;
}

export interface ParsedCell {
  raw: string;
  text: string;
  value: number | null;
  prefix: string;
  suffix: string;
  bold: boolean;
  isPercent: boolean;
  isCurrency: boolean;
  dateMs: number | null;
}

export interface ParsedRow {
  label: string;
  sub: string;
  cells: ParsedCell[];
}

export interface VizSpec {
  type: CanonicalVizType;
  title: string;
  subtitle: string;
  note: string;
  footer: string[];
  unit: string;
  xunit: string;
  xLabel: string;
  yLabel: string;
  scale: "linear" | "log";
  xscale: "linear" | "log";
  min: number | null;
  max: number | null;
  target: number | null;
  targetLabel: string;
  stacked: boolean;
  smooth: boolean;
  points: boolean;
  frontier: "" | "up-left" | "up-right" | "down-left" | "down-right";
  highlight: string;
  tone: "info" | "note" | "positive" | "warning";
  interactive: boolean;
  databars: boolean;
  heatmap: boolean;
  searchable: boolean;
  maxSlices: number;
  columns: number;
  theme?: ThemeInput;
  rowHeader: string;
  headers: string[];
  rows: ParsedRow[];
  bodyText: string;
  children?: VizSpec[];
  direction?: "lr" | "tb";
  flowGraph?: {
    direction: "lr" | "tb";
    nodes: Array<{
      id: string;
      label: string;
      sub: string;
      shape: "box" | "pill" | "circle" | "diamond" | "db";
      tone: "default" | "accent" | "secondary" | "tertiary" | "positive" | "warning" | "negative" | "muted";
      group?: string;
    }>;
    edges: Array<{ from: string; to: string; label: string; style: "solid" | "dashed" | "bi" }>;
    groups: Array<{ id: string; title: string; nodeIds: string[] }>;
  };
  rawSource: string;
}

export interface ValidationIssue {
  line: number;
  severity: "error" | "warning";
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
  spec?: VizSpec;
}

export interface RenderOptions {
  theme?: ThemeInput;
  /** Cascade of themes applied in order (preset -> workspace -> document -> block). */
  themeCascade?: Array<ThemeInput | undefined>;
  /** Hide interactive hover toolbar (useful for static screenshots). */
  toolbar?: boolean;
  /** Unique prefix for SVG IDs (auto-generated if omitted). */
  idPrefix?: string;
  /** Include source block in a data attribute for View Source / Copy CSV. */
  includeSource?: boolean;
  /** Whether to append theme.footer to this card (false inside full compiled reports where footer sits once at document bottom). */
  showThemeFooter?: boolean;
  /** Compact coordinate geometry for side-by-side multi-panel grid cells so text stays crisp at 1:1 scale. */
  compact?: boolean;
  /** Target container pixel width (e.g. 310 on mobile/sidebars) so chart SVGs lay out at 1:1 readable font size (>= 11px). */
  width?: number;
  /** Inherit theme CSS variables from the host document's `:root` so live light/dark toggling updates every card. */
  inheritTheme?: boolean;
}

export interface DocumentOptions {
  title?: string;
  subtitle?: string;
  author?: string;
  date?: string;
  theme?: ThemeInput;
  themeCascade?: Array<ThemeInput | undefined>;
  /** Show table of contents when >= 3 h2 headings exist. Default true. */
  toc?: boolean;
  /** Show light/dark theme toggle button in report header. Default true. */
  themeToggle?: boolean;
  /** Inline runtime JS + CSS into the HTML output (default true, 100% offline). */
  standalone?: boolean;
  /** Optional raw CSS string to inline (defaults to bundled ant-viz.css). */
  cssText?: string;
  /** Optional raw IIFE runtime JS to inline (defaults to bundled ant-viz.iife.js). */
  runtimeJs?: string;
}

export type ScratchpadKind = "html" | "svg" | "canvas" | "app";

export interface ScratchpadSpec {
  kind: ScratchpadKind;
  title?: string;
  content: string;
}

export interface ScratchpadValidationResult {
  valid: boolean;
  kind: ScratchpadKind;
  issues: ValidationIssue[];
}

export interface ScratchpadEdit {
  old_string: string;
  new_string: string;
}

export interface ScratchpadPatchResult {
  ok: boolean;
  content: string;
  applied: number;
  error?: string;
}

export interface ScratchpadBuildOptions {
  theme?: ThemeInput;
  themeCascade?: Array<ThemeInput | undefined>;
  preferDark?: boolean;
  /** Optional raw `ant-canvas.bundle.js` string to inline when the sketch uses `AntCanvas` or `kind: "canvas"`. */
  bundleJs?: string;
  /** Optional extra CSS to inline. */
  cssText?: string;
  /** Force inlining `bundleJs` even if the sketch does not mention `AntCanvas`. */
  includeCanvas?: boolean;
}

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
