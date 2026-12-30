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
  | "grid";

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
  | "grid";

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

export declare const THEME_PRESETS: Record<Exclude<ThemePresetName, "auto">, unknown>;
export declare function parseViz(source: string): VizSpec;
export declare function validateViz(source: string): ValidationResult;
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
export declare const AntCanvas: Record<string, unknown>;
export default AntCanvas;
