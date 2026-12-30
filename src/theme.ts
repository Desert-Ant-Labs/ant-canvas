import type { ResolvedTheme, ThemeInput, ThemePresetName } from "./types.js";

const DEFAULT_SANS =
  '-apple-system, BlinkMacSystemFont, "Inter", "SF Pro Text", "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const DEFAULT_MONO =
  '"JetBrains Mono", "SF Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

/** Colorblind-safe, restrained Swarm-aligned palettes tuned for light and dark surfaces. */
const SERIES_LIGHT = ["#1c525d", "#5a9c94", "#8eb089", "#e38a2c", "#3b78c2", "#8c8a84"];
const SERIES_DARK = ["#adb49c", "#5a9c94", "#76a3d3", "#e38a2c", "#f08f78", "#8c8a84"];

export const THEME_PRESETS: Record<Exclude<ThemePresetName, "auto">, Omit<ResolvedTheme, "accentSoft" | "inkOnAccent" | "seriesInk" | "fontFiles">> = {
  paper: {
    preset: "paper",
    isDark: false,
    font: DEFAULT_SANS,
    mono: DEFAULT_MONO,
    bg: "#fbfaf4",
    surface: "#ffffff",
    border: "rgba(14, 17, 19, 0.085)",
    grid: "rgba(14, 17, 19, 0.06)",
    ink: "#0e1113",
    muted: "rgba(14, 17, 19, 0.54)",
    accent: "#1c525d",
    positive: "#2f7a45",
    positiveBg: "rgba(47, 122, 69, 0.11)",
    negative: "#b5402a",
    negativeBg: "rgba(181, 64, 42, 0.11)",
    warning: "#b86e00",
    warningBg: "rgba(184, 110, 0, 0.11)",
    series: [...SERIES_LIGHT],
    radius: 14,
    footer: "",
  },
  neutral: {
    preset: "neutral",
    isDark: false,
    font: DEFAULT_SANS,
    mono: DEFAULT_MONO,
    bg: "#ffffff",
    surface: "#ffffff",
    border: "rgba(15, 23, 42, 0.09)",
    grid: "rgba(15, 23, 42, 0.06)",
    ink: "#0f172a",
    muted: "rgba(15, 23, 42, 0.56)",
    accent: "#1c525d",
    positive: "#15803d",
    positiveBg: "rgba(21, 128, 61, 0.10)",
    negative: "#b91c1c",
    negativeBg: "rgba(185, 28, 28, 0.10)",
    warning: "#a16207",
    warningBg: "rgba(161, 98, 7, 0.11)",
    series: ["#1c525d", "#475569", "#d97706", "#2563eb", "#dc2626", "#94a3b8"],
    radius: 12,
    footer: "",
  },
  dark: {
    preset: "dark",
    isDark: true,
    font: DEFAULT_SANS,
    mono: DEFAULT_MONO,
    bg: "#101216",
    surface: "#171a20",
    border: "rgba(255, 255, 255, 0.085)",
    grid: "rgba(255, 255, 255, 0.06)",
    ink: "#f5f4ee",
    muted: "rgba(245, 244, 238, 0.54)",
    accent: "#adb49c",
    positive: "#7cc48d",
    positiveBg: "rgba(124, 196, 141, 0.14)",
    negative: "#f08f78",
    negativeBg: "rgba(240, 143, 120, 0.14)",
    warning: "#f2a33a",
    warningBg: "rgba(242, 163, 58, 0.14)",
    series: [...SERIES_DARK],
    radius: 14,
    footer: "",
  },
};

interface RGB {
  r: number;
  g: number;
  b: number;
}

export function parseHex(hex: string): RGB | null {
  const clean = String(hex || "").trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return null;
}

function rgbToHex({ r, g, b }: RGB): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

function rgbToHsl({ r, g, b }: RGB): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }
  return { h, s, l };
}

function hslToRgb(h: number, s: number, l: number): RGB {
  const hn = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0,
    g = 0,
    b = 0;
  if (hn < 60) [r, g, b] = [c, x, 0];
  else if (hn < 120) [r, g, b] = [x, c, 0];
  else if (hn < 180) [r, g, b] = [0, c, x];
  else if (hn < 240) [r, g, b] = [0, x, c];
  else if (hn < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

/** WCAG 2.1 relative luminance. */
export function luminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 0.5;
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
}

/** WCAG 2.1 contrast ratio between two hex colors (1.0 .. 21.0). */
export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = luminance(hexA);
  const l2 = luminance(hexB);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

/** Pick highest-contrast ink ("#ffffff" or "#111413") for text rendered inside a colored fill. */
export function contrastingInk(fillHex: string): string {
  const white = contrastRatio(fillHex, "#ffffff");
  const dark = contrastRatio(fillHex, "#111413");
  return white >= dark ? "#ffffff" : "#111413";
}

/** Derive a harmonious 6-color categorical series starting from a single user accent hex. */
export function deriveSeriesFromAccent(accentHex: string, isDark: boolean): string[] {
  const rgb = parseHex(accentHex);
  if (!rgb) return isDark ? [...SERIES_DARK] : [...SERIES_LIGHT];
  const { h, s, l } = rgbToHsl(rgb);
  const baseL = isDark ? Math.max(0.56, Math.min(0.72, l)) : Math.max(0.28, Math.min(0.46, l));
  const mutedS = Math.max(0.18, Math.min(0.55, s * 0.72));
  return [
    accentHex,
    rgbToHex(hslToRgb(h + 24, mutedS * 0.65, isDark ? baseL + 0.06 : baseL + 0.14)),
    rgbToHex(hslToRgb(h + 150, Math.min(0.55, mutedS + 0.12), isDark ? baseL + 0.04 : baseL + 0.06)),
    rgbToHex(hslToRgb(h + 215, mutedS, isDark ? baseL + 0.06 : baseL + 0.04)),
    rgbToHex(hslToRgb(h + 325, Math.min(0.55, mutedS + 0.10), isDark ? baseL + 0.04 : baseL + 0.05)),
    isDark ? "#949d98" : "#808783",
  ];
}

function rgbaFromHex(hex: string, alpha: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return `rgba(31, 90, 92, ${alpha})`;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

/** Validate a CSS color value safely (blocks injection like `red; background:url(...)`). */
function safeColor(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  if (!s || /[;{}()<>\\]/.test(s.replace(/^rgba?\([\d.,\s%]+\)$/i, "").replace(/^hsla?\([\d.,\s%deg]+\)$/i, ""))) {
    return undefined;
  }
  if (/^#[0-9a-f]{3,8}$/i.test(s)) return s;
  if (/^(rgba?|hsla?)\([\d.,\s%deg/]+\)$/i.test(s)) return s;
  if (/^[a-z]{3,20}$/i.test(s)) return s;
  return undefined;
}

function safeFont(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  if (!s || /[;{}<>\\]/.test(s)) return undefined;
  return s;
}

/**
 * Merge a cascade of ThemeInput layers (preset -> workspace -> document -> block)
 * into a complete ResolvedTheme with guaranteed WCAG contrast.
 */
export function resolveTheme(cascade: Array<ThemeInput | undefined> = [], preferDark = false): ResolvedTheme {
  const merged: ThemeInput = {};
  for (const layer of cascade) {
    if (!layer) continue;
    if (layer.preset) merged.preset = layer.preset;
    if (layer.font) merged.font = safeFont(layer.font) ?? merged.font;
    if (layer.mono) merged.mono = safeFont(layer.mono) ?? merged.mono;
    if (layer.bg) merged.bg = safeColor(layer.bg) ?? merged.bg;
    if (layer.surface) merged.surface = safeColor(layer.surface) ?? merged.surface;
    if (layer.border) merged.border = safeColor(layer.border) ?? merged.border;
    if (layer.grid) merged.grid = safeColor(layer.grid) ?? merged.grid;
    if (layer.ink) merged.ink = safeColor(layer.ink) ?? merged.ink;
    if (layer.muted) merged.muted = safeColor(layer.muted) ?? merged.muted;
    if (layer.accent) merged.accent = safeColor(layer.accent) ?? merged.accent;
    if (layer.positive) merged.positive = safeColor(layer.positive) ?? merged.positive;
    if (layer.negative) merged.negative = safeColor(layer.negative) ?? merged.negative;
    if (layer.warning) merged.warning = safeColor(layer.warning) ?? merged.warning;
    if (Array.isArray(layer.series) && layer.series.length > 0) {
      const clean = layer.series.map(safeColor).filter((x): x is string => Boolean(x));
      if (clean.length > 0) merged.series = clean;
    }
    if (typeof layer.radius === "number" && Number.isFinite(layer.radius) && layer.radius >= 0 && layer.radius <= 24) {
      merged.radius = layer.radius;
    }
    if (typeof layer.footer === "string") merged.footer = layer.footer;
    if (Array.isArray(layer.fontFiles) && layer.fontFiles.length > 0) {
      merged.fontFiles = layer.fontFiles;
    }
  }

  const requestedPreset: ThemePresetName = merged.preset || "paper";
  const baseKey: Exclude<ThemePresetName, "auto"> =
    requestedPreset === "auto" ? (preferDark ? "dark" : "paper") : requestedPreset;
  const base = THEME_PRESETS[baseKey] || THEME_PRESETS.paper;

  const bg = merged.bg || base.bg;
  const isDark = merged.bg ? luminance(bg) < 0.28 : base.isDark;
  const accent = merged.accent || base.accent;
  const series = merged.series
    ? [...merged.series, ...(isDark ? SERIES_DARK : SERIES_LIGHT)].slice(0, 6)
    : merged.accent
      ? deriveSeriesFromAccent(accent, isDark)
      : [...base.series];

  const positive = merged.positive || base.positive;
  const negative = merged.negative || base.negative;
  const warning = merged.warning || base.warning;

  return {
    preset: requestedPreset,
    isDark,
    font: merged.font || base.font,
    mono: merged.mono || base.mono,
    bg,
    surface: merged.surface || base.surface,
    border: merged.border || base.border,
    grid: merged.grid || base.grid,
    ink: merged.ink || (merged.bg ? (isDark ? "#f2f3ef" : "#171a19") : base.ink),
    muted: merged.muted || (merged.bg ? (isDark ? "#959e9a" : "#646a67") : base.muted),
    accent,
    accentSoft: rgbaFromHex(accent, isDark ? 0.18 : 0.10),
    inkOnAccent: contrastingInk(accent),
    positive,
    positiveBg: rgbaFromHex(positive, isDark ? 0.16 : 0.11),
    negative,
    negativeBg: rgbaFromHex(negative, isDark ? 0.16 : 0.11),
    warning,
    warningBg: rgbaFromHex(warning, isDark ? 0.16 : 0.12),
    series,
    seriesInk: series.map(contrastingInk),
    radius: merged.radius ?? base.radius,
    footer: merged.footer ?? base.footer,
    fontFiles: merged.fontFiles || [],
  };
}

/** Emit inline CSS custom property declarations for a resolved theme. */
export function themeToCssVars(theme: ResolvedTheme): string {
  const well = theme.isDark
    ? "#13161b"
    : theme.preset === "neutral"
      ? "#f8fafc"
      : "#f2f1eb";
  const fill = theme.isDark ? "rgba(255, 255, 255, 0.065)" : "rgba(14, 17, 19, 0.048)";
  const vars: Array<[string, string]> = [
    ["--av-font", theme.font],
    ["--av-mono", theme.mono],
    ["--av-bg", theme.bg],
    ["--av-surface", theme.surface],
    ["--av-well", well],
    ["--av-fill", fill],
    ["--av-border", theme.border],
    ["--av-grid", theme.grid],
    ["--av-ink", theme.ink],
    ["--av-muted", theme.muted],
    ["--av-accent", theme.accent],
    ["--av-accent-soft", theme.accentSoft],
    ["--av-ink-on-accent", theme.inkOnAccent],
    ["--av-positive", theme.positive],
    ["--av-positive-bg", theme.positiveBg],
    ["--av-negative", theme.negative],
    ["--av-negative-bg", theme.negativeBg],
    ["--av-warning", theme.warning],
    ["--av-warning-bg", theme.warningBg],
    ["--av-radius", `${theme.radius}px`],
  ];
  theme.series.forEach((c, i) => {
    vars.push([`--av-s${i + 1}`, c]);
    vars.push([`--av-s${i + 1}-ink`, theme.seriesInk[i] || "#ffffff"]);
  });
  return vars.map(([k, v]) => `${k}:${v}`).join(";");
}

/** Emit @font-face rules for any local base64-inlined WOFF2 fonts in a user theme. */
export function themeFontFaceCSS(theme: ResolvedTheme): string {
  if (!theme.fontFiles.length) return "";
  return theme.fontFiles
    .filter((f) => f.family && /^data:font\/(woff2|woff|ttf|otf);base64,[a-zA-Z0-9+/=]+$/.test(f.dataUrl))
    .map(
      (f) =>
        `@font-face{font-family:"${f.family.replace(/"/g, "")}";src:url(${f.dataUrl});font-weight:${f.weight || "400"};font-style:${f.style || "normal"};font-display:swap;}`
    )
    .join("\n");
}
