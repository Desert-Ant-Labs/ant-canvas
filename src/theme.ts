import type { ChartPaletteName, ResolvedTheme, ThemeInput, ThemePresetName } from "./types.js";

const DEFAULT_SANS =
  '-apple-system, BlinkMacSystemFont, "Inter", "SF Pro Text", "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const DEFAULT_MONO =
  '"JetBrains Mono", "SF Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

/**
 * Communicative muted color hierarchies:
 * [0] primary (subject), [1] secondary (key comparison), [2] tertiary,
 * [3..8] other 1..6 (calibrated muted stones/neutrals that recede cleanly).
 */
export const CHART_PALETTES: Record<ChartPaletteName, { label: string; light: string[]; dark: string[] }> = {
  editorial: {
    label: "Editorial",
    light: ["#2a626b", "#6c8f92", "#9eb3ad", "#bdbbb3", "#cfcdc6", "#e1dfd8", "#9c9a92", "#c7c2b9", "#dbd7cf"],
    dark: ["#6ba6ad", "#8ea699", "#586e75", "#484f58", "#3b414a", "#30353d", "#707780", "#67635d", "#514e4a"],
  },
  sage: {
    label: "Sage",
    light: ["#2d4a3e", "#68877a", "#9db2a7", "#b6bcb8", "#cacfca", "#dde0dd", "#8d9691", "#c2bdb4", "#d7d3cb"],
    dark: ["#adb49c", "#6e8a7d", "#4e635a", "#464d4b", "#3a403f", "#2f3433", "#717976", "#65625c", "#504e49"],
  },
  slate: {
    label: "Slate",
    light: ["#274463", "#617d99", "#95abc0", "#b4bcc4", "#c9cfd6", "#dce0e5", "#8995a3", "#bebbb5", "#d5d2cd"],
    dark: ["#93b4d4", "#5f7a96", "#475b70", "#444b54", "#383e47", "#2e333b", "#6f7985", "#636260", "#4f4e4c"],
  },
  terracotta: {
    label: "Terracotta",
    light: ["#9a4b39", "#8c7b70", "#b8aba0", "#c4beb6", "#d4d0ca", "#e3e0dc", "#948b83", "#a89f96", "#cdc7bf"],
    dark: ["#d4836e", "#918075", "#665c55", "#4c4846", "#3e3b3a", "#323030", "#78726e", "#66615d", "#524e4b"],
  },
  mono: {
    label: "Monochrome",
    light: ["#14171a", "#4c535a", "#7d848b", "#a3a9af", "#bfc4c9", "#d6dade", "#666d74", "#91979e", "#cbd0d4"],
    dark: ["#ecebe4", "#a8abb0", "#787d84", "#585e66", "#454b52", "#363b42", "#8c9198", "#696e75", "#4d535a"],
  },
};

const SERIES_LIGHT = CHART_PALETTES.editorial.light;
const SERIES_DARK = CHART_PALETTES.editorial.dark;

export const THEME_PRESETS: Record<Exclude<ThemePresetName, "auto">, Omit<ResolvedTheme, "palette" | "accentSoft" | "inkOnAccent" | "seriesInk" | "fontFiles">> = {
  paper: {
    preset: "paper",
    isDark: false,
    font: DEFAULT_SANS,
    mono: DEFAULT_MONO,
    bg: "#fbfaf4",
    surface: "#ffffff",
    border: "rgba(28, 25, 20, 0.085)",
    grid: "rgba(28, 25, 20, 0.06)",
    ink: "#141311",
    muted: "rgba(20, 19, 17, 0.54)",
    accent: "#1c1b18",
    positive: "#2d7a4f",
    positiveBg: "rgba(45, 122, 79, 0.10)",
    negative: "#b54534",
    negativeBg: "rgba(181, 69, 52, 0.10)",
    warning: "#a86819",
    warningBg: "rgba(168, 104, 25, 0.11)",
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
    accent: "#0f172a",
    positive: "#2d7a4f",
    positiveBg: "rgba(45, 122, 79, 0.10)",
    negative: "#b54534",
    negativeBg: "rgba(181, 69, 52, 0.10)",
    warning: "#a86819",
    warningBg: "rgba(168, 104, 25, 0.11)",
    series: [...SERIES_LIGHT],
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
    accent: "#e8e7e0",
    positive: "#6eb887",
    positiveBg: "rgba(110, 184, 135, 0.14)",
    negative: "#d97866",
    negativeBg: "rgba(217, 120, 102, 0.14)",
    warning: "#d99d4a",
    warningBg: "rgba(217, 157, 74, 0.14)",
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

/** Derive a muted communicative 9-color hierarchy (primary -> secondary -> tertiary -> muted others) from a single user accent hex. */
export function deriveSeriesFromAccent(accentHex: string, isDark: boolean): string[] {
  const rgb = parseHex(accentHex);
  const fallback = isDark ? SERIES_DARK : SERIES_LIGHT;
  if (!rgb) return [...fallback];
  const { h, s, l } = rgbToHsl(rgb);
  const baseL = isDark ? Math.max(0.56, Math.min(0.74, l)) : Math.max(0.24, Math.min(0.44, l));
  const softS = Math.max(0.10, Math.min(0.32, s * 0.52));
  const paleS = Math.max(0.06, Math.min(0.20, s * 0.30));
  return [
    accentHex,
    rgbToHex(hslToRgb(h + 10, softS, isDark ? Math.max(0.46, baseL - 0.12) : Math.min(0.56, baseL + 0.16))),
    rgbToHex(hslToRgb(h + 18, paleS, isDark ? Math.max(0.36, baseL - 0.22) : Math.min(0.68, baseL + 0.28))),
    ...fallback.slice(3),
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
    if (layer.palette && layer.palette in CHART_PALETTES) merged.palette = layer.palette;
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
    if (layer.primary) merged.primary = safeColor(layer.primary) ?? merged.primary;
    if (layer.secondary) merged.secondary = safeColor(layer.secondary) ?? merged.secondary;
    if (layer.tertiary) merged.tertiary = safeColor(layer.tertiary) ?? merged.tertiary;
    if (Array.isArray(layer.others) && layer.others.length > 0) {
      const cleanOthers = layer.others.map(safeColor).filter((x): x is string => Boolean(x));
      if (cleanOthers.length > 0) merged.others = cleanOthers;
    }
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
  const paletteName: ChartPaletteName = merged.palette && merged.palette in CHART_PALETTES ? merged.palette : "editorial";
  const paletteSeries = isDark ? CHART_PALETTES[paletteName].dark : CHART_PALETTES[paletteName].light;
  const accent = merged.accent || base.accent;

  let series: string[];
  if (merged.series) {
    series = [...merged.series, ...paletteSeries].slice(0, 9);
  } else if (merged.palette) {
    series = [...paletteSeries];
  } else if (merged.accent) {
    series = deriveSeriesFromAccent(accent, isDark);
  } else {
    series = [...paletteSeries];
  }

  if (merged.primary) series[0] = merged.primary;
  if (merged.secondary) series[1] = merged.secondary;
  if (merged.tertiary) series[2] = merged.tertiary;
  if (merged.others) {
    merged.others.slice(0, 6).forEach((c, idx) => {
      series[3 + idx] = c;
    });
  }

  const positive = merged.positive || base.positive;
  const negative = merged.negative || base.negative;
  const warning = merged.warning || base.warning;

  return {
    preset: requestedPreset,
    palette: paletteName,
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
    accentSoft: rgbaFromHex(accent, isDark ? 0.14 : 0.08),
    inkOnAccent: contrastingInk(accent),
    positive,
    positiveBg: rgbaFromHex(positive, isDark ? 0.14 : 0.10),
    negative,
    negativeBg: rgbaFromHex(negative, isDark ? 0.14 : 0.10),
    warning,
    warningBg: rgbaFromHex(warning, isDark ? 0.14 : 0.11),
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
      : "#f6f5ef";
  const fill = theme.isDark
    ? "rgba(255, 255, 255, 0.065)"
    : theme.preset === "neutral"
      ? "rgba(15, 23, 42, 0.045)"
      : "rgba(28, 25, 20, 0.042)";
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
