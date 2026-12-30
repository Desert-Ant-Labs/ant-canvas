# ant-canvas

Lightweight, zero-dependency data visualization, interactive table, and standalone HTML document engine for Desert Ant CLI and Swarm.

## Features

- Eight declarative primitives written as short key lines plus a Markdown pipe table, CSV, or JSON: `kpi`, `bar` / `column`, `line` / `area`, `scatter` (with Pareto frontier and collision-free labels), `donut` / `stack`, `table` (sortable, filterable, inline data bars, heatmap tint), `callout`, and multi-panel `grid` dashboards.
- Lightweight theme override system with four built-in presets (`paper`, `neutral`, `dark`, `auto`), single-accent palette derivation, automatic WCAG contrast for text inside colored fills, and local WOFF2 font embedding.
- Built-in hover tooltips, clickable series toggles, SVG download, 2x PNG download, CSV copy, and source data toggle.
- Single-file offline HTML report compiler (`compileDocument`) with 3.0KB gzipped runtime JS, 3.6KB gzipped CSS, dark/light toggle, table of contents, and print-ready PDF styles.
- Flicker-free streaming skeleton for unclosed ` ```canvas ` / ` ```viz ` / ` ```chart ` fences during live LLM output.

## Build and test

```bash
npm run build
npm test
npm run test:visual
npm run check
```

## Example block

````markdown
```canvas
type: bar
title: Quarterly Revenue by Region
unit: K
target: 300

| Region | Q3 | Q4 |
| --- | --- | --- |
| EMEA | €280 | €340 |
| North America | €210 | €265 |
| APAC | €145 | €190 |
```
````

## Theme override

Pass a theme object via `.desertant/theme.json`, YAML frontmatter, or `resolveTheme`:

```json
{
  "preset": "neutral",
  "font": "Inter, system-ui, sans-serif",
  "mono": "JetBrains Mono, ui-monospace, monospace",
  "accent": "#2563eb",
  "radius": 8,
  "footer": ""
}
```
