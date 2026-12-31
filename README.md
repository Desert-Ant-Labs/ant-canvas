# ant-canvas

Lightweight, zero-dependency data visualization, interactive table, and standalone HTML document engine shared across Desert Ant CLI and Swarm.

Every chart, KPI strip, interactive table, and dashboard compiles from short declarative text blocks or imperative JavaScript calls into offline SVG and HTML. Nothing phones home, no CDN scripts load at runtime, and every visual ships with built-in Copy and Save actions.

## Why ant-canvas

Local models perform far better writing a 10-line data block than hand-coding 300 lines of Chart.js, D3, or SVG layout math. `ant-canvas` parses forgiving Markdown pipe tables, CSV, or JSON arrays and handles nice axis ticks, collision-free scatter and line labels, responsive container layouts, light and dark themes, and print-ready PDF CSS in one small bundle.

- Standalone HTML report runtime: `5.1KB` gzipped JS + `4.4KB` gzipped CSS.
- Complete single-file drop-in bundle (`ant-canvas.bundle.js`): `30.7KB` gzipped (JS + CSS combined).
- Native SwiftPM package (`AntCanvasKit`) runs in-process on macOS and iOS via `JavaScriptCore` with no Node or browser dependency.

## Supported visual types

Write fenced ` ```canvas `, ` ```viz `, or ` ```chart ` blocks inside any Markdown document:

| Type | Best for | Key options |
| --- | --- | --- |
| `kpi` | 1 to 4 headline metrics with deltas and sparklines | `columns` |
| `bar` | Horizontal comparisons, long labels, negative values | `unit`, `target`, `stacked`, `scale: log` |
| `column` | Up to 10 vertical categories, grouped or stacked | `unit`, `target`, `stacked`, `max` |
| `line` / `area` | Time series and trends with direct end labels | `smooth: true`, `points: true`, `target` |
| `scatter` | 2D comparisons and Pareto frontiers with collision-free labels | `x`, `y`, `xunit`, `unit`, `frontier: up-left` |
| `donut` / `stack` | Part-to-whole composition (auto-groups tail into Other) | `max_slices`, `unit` |
| `table` | Sortable, filterable data grids with tabular numerals | `databars: true`, `heatmap: true`, `searchable: true` |
| `callout` | Highlighted takeaways and methodology notes | `tone: info`, `positive`, `warning` |
| `grid` | Multi-panel responsive dashboards separated by `---` | `columns: 2` or `3` |

## Quick example

````markdown
```canvas
type: bar
title: Quarterly Revenue by Region
sub: Thousands of euros, higher is better
unit: K
target: 300

| Region | Q3 | Q4 |
| --- | --- | --- |
| EMEA | €280 | €340 |
| North America | €210 | €265 |
| APAC | €145 | €190 |
```
````

## Copy and Save actions

Every rendered chart, KPI strip, and table has two quiet top-right controls matching Swarm: a one-click **Copy** button and an overflow **`...`** menu.

- **One-click Copy:** copies a 2x PNG on charts and KPI strips, or an aligned Markdown + HTML/TSV table on tables.
- **Copy Image / Copy Table / Copy CSV:** renders 2x PNGs for charts, KPIs, and tables, or copies aligned Markdown, Excel/Sheets/Numbers tables, and RFC 4180 CSV.
- **Save PNG (2x) / Save SVG / Save CSV:** crisp raster, vector, or CSV downloads with theme variables resolved inline.
- **View Source Data:** toggles the raw declarative block underneath the card.
- **Native WebKit bridge:** when hosted inside Swarm's `WKWebView` (`window.webkit.messageHandlers.antCanvas`), Copy and Save delegate directly to native macOS and iOS pasteboard and share sheets.

## Theme overrides

Override colors, typography, corner radius, and optional document footer without writing CSS. Four built-in presets ship out of the box: `paper` (warm cream Swarm-aligned light default), `neutral` (crisp white corporate), `dark` (Swarm charcoal dark), and `auto`.

```json
{
  "preset": "neutral",
  "font": "Inter, system-ui, sans-serif",
  "mono": "JetBrains Mono, ui-monospace, monospace",
  "bg": "#ffffff",
  "surface": "#f8fafc",
  "ink": "#0f172a",
  "accent": "#2563eb",
  "series": ["#2563eb", "#475569", "#d97706", "#059669", "#dc2626", "#94a3b8"],
  "radius": 8,
  "footer": ""
}
```

Themes cascade across four layers: built-in preset, user or workspace file (`.desertant/theme.json` or `~/.config/desertant/theme.json`), YAML frontmatter or CLI flags, and per-block overrides. Supplying a single `accent` hex automatically derives a harmonious six-color series palette and calculates WCAG 2.1 text contrast for labels inside colored fills.

## Using ant-canvas

### JavaScript and TypeScript

```js
import { renderCanvas, hydrateAll, compileDocument } from "@desert-ant/ant-canvas";

const html = renderCanvas(blockSource, { theme: { preset: "paper" } });
container.innerHTML = html;
hydrateAll(container);
```

### Custom HTML artifacts

Load `ant-canvas.bundle.js` (or let Desert Ant CLI and Swarm inline it automatically) and call imperative helpers:

```js
AntCanvas.bar("#chart", {
  title: "Latency by Harness",
  unit: "s",
  data: [
    { Harness: "Desert Ant", Median: 15.6 },
    { Harness: "Rival", Median: 49.0 },
  ],
});
```

### SwiftPM (`AntCanvasKit`)

Add this repository as a Swift package dependency and import `AntCanvasKit`:

```swift
import AntCanvasKit

let issues = AntCanvasKit.validate(blockSource)
let standaloneHTML = try AntCanvasKit.compileDocument(
    markdown: markdownText,
    theme: AntCanvasTheme(preset: "paper", accent: "#1c525d")
)
let webViewHTML = AntCanvasKit.embedHTML(block: blockSource, theme: theme)
```

### Agent skill and MCP server

`SKILL.md` teaches coding and chat agents (Swarm, Claude Code, Codex, Desert Ant CLI) when and how to emit inline ` ```canvas ` blocks. For agents that need validation and standalone `.html` compilation over MCP, run the zero-dependency stdio server:

```bash
node bin/ant-canvas-mcp.mjs
```

It exposes two tools: `validate_canvas` and `render_report`.

## Security model

- All text, labels, attributes, and CSV/HTML exports are escaped; dangerous CSS values and non-HTTP link schemes (`javascript:`) are rejected.
- Compiled HTML reports contain zero external scripts, fonts, or network requests.
- Embedded `WKWebView` cards include a strict local-only Content Security Policy (`default-src 'none'`).

## Development

```bash
npm run build        # Bundle ESM, IIFE, runtime, CSS, single-file bundle, and sync SwiftPM resources
npm test             # Run Node unit, parser, theme, XSS, and offline document tests
npm run test:visual  # Capture retina Chrome previews and run live CDP DOM interaction tests
npm run check        # Run build, unit tests, and Chrome verification together
swift test           # Run SwiftPM AntCanvasKit tests on macOS
```

## License

[Desert Ant Labs Source-Available License](https://license.desertant.com/). The link has the full terms. For licensing, email <licensing@desertant.com>.
