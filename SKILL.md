---
name: ant-canvas
description: Create inline charts, KPI strips, interactive sortable tables, multi-panel dashboards, and standalone offline HTML reports using ant-canvas. Use when presenting comparisons, trends, metrics, CSV/spreadsheet findings, or shareable reports in Desert Ant CLI, Swarm, Claude Code, or Codex.
---

# ant-canvas

Use `ant-canvas` whenever numbers, trends, comparisons, or multi-row datasets read clearer as a visual or interactive table than as prose. Both Desert Ant CLI Web UI and Swarm render fenced ` ```canvas ` blocks live inline with one-click Copy and Save actions.

## Inline visual blocks

Write a fenced ` ```canvas ` block directly in your reply or Markdown file:

````markdown
```canvas
type: bar
title: Median Turn Time by Harness
sub: Lower is better (seconds)
unit: s

| Harness | Time |
| --- | --- |
| Desert Ant | 15.6 |
| Pi | 42.2 |
| Goose | 49.0 |
```
````

## Visual types

- `kpi`: 1 to 4 headline numbers with optional `Delta`, `Note`, and `Spark` columns (`| Metric | Value | Delta | Note |`). Only add `Spark` for true sequential time series, never for categorical comparisons or single-point snapshots.
- `bar`: horizontal bars (best for ranked comparisons and longer labels). Supports `unit`, `target`, `stacked: true`, `scale: log`.
- `column`: vertical bars (up to 10 categories). Supports `unit`, `target`, `stacked: true`.
- `line` / `area`: trends over time with direct end labels. Supports `smooth: true`, `points: true`, `target`, `target_label`.
- `scatter`: 2D comparisons and Pareto frontiers. Set `x`, `y`, `xunit`, `unit`, and optional `frontier: up-left` (or `up-right`, `down-left`, `down-right`).
- `donut` / `stack`: part-to-whole composition.
- `table`: sortable, searchable table with `databars: true`, `heatmap: true`, `searchable: true`.
- `callout`: concise takeaway box (`tone: info`, `positive`, `warning`).
- `flow`: declarative architecture, pipeline, state, or decision diagram (`direction: lr` or `tb`). Write compact arrows (`A[Client] -> B[Server | accent]: HTTPS -> C[(SQLite)]`), shapes (`[Box]`, `(Pill)`, `((Circle))`, `{Diamond}`, `[(Database)]`), tones (`| accent`, `| positive`, `| warning`, `| negative`, `| muted`), dashed feedback edges (`-->`), and optional `group Name { ... }` swimlanes.
- `grid`: 2- or 3-column dashboard (`columns: 2`) with child panels separated by `---`.

## Interactive Scratchpad sketches

When the user asks for a custom interactive explainer, calculator, simulator, wireframe, or freeform SVG diagram:

1. Call the `scratchpad` tool with `kind: "html"` or `kind: "svg"` (or `kind: "canvas"` for a standalone side-pane chart/flow).
2. Keep sketches self-contained and offline with zero external CDN URLs. Use the preloaded `--av-*` theme tokens and utility classes (`.card`, `.grid`, `.row`, `.stack`, `.kpi`, `.badge`, `.btn`, `input[type=range]`), plus `window.AntCanvas` for embedded charts and `window.AntSketch.onThemeChange(fn)` for live light/dark sync.
3. On follow-up tweaks, patch incrementally using `old_string` and `new_string` instead of regenerating the full file.

## Standalone offline HTML reports

When the user asks for a shareable report, board pack, or HTML dashboard:

1. Write Markdown with optional YAML frontmatter (`title`, `subtitle`, `author`, `date`, and optional `theme:` overrides such as `preset: neutral`, `accent: "#2563eb"`, `font`, `radius`, `footer`) plus ` ```canvas ` blocks.
2. Call the `render_report` tool (in Desert Ant CLI or via `ant-canvas-mcp`) or run `desertant render report.md -o report.html`.
3. Every compiled `.html` file is 100% offline with zero CDN dependencies, dark/light toggle, print/PDF styles, and Copy/Save controls.

## Color hierarchy (for clear visual communication)

Series colors are assigned in column order (`column 1` = primary, `column 2` = secondary, `column 3` = tertiary, `columns 4+` = muted grayscale). Use this deliberately:

- **Put the hero or subject first:** Always place your primary metric, product, or "us" series in the first data column so it wears the primary Teal highlight.
- **Multi-segment breakdowns (2 to 3 distinct categories):** Keep the default `editorial` (`Teal`) palette: Teal primary, muted Terracotta secondary, Warm Sand tertiary, and grayscale for `Other 1..6`.
- **Hero vs rivals benchmarks:** Set `palette: focus` in YAML frontmatter (or `workspace_render_report`) so only the first series wears Teal and every comparison bar recedes into stepped grayscale.
- **Other built-in palettes:** `sage`, `slate`, `terracotta`, and `mono` (or override individual roles via `primary:`, `secondary:`, `tertiary:`, `others:`).

## Rules for clean visuals

- Pick the simplest chart type that answers the question; do not wrap a single number in a bar chart.
- Keep titles short and concrete, and put units in `sub` or `unit`.
- Only add a `Spark` column to `kpi` blocks for true sequential time series; use `Note` for static snapshots or benchmark summaries.
- Keep data honest: every number must come from the user's files or measured results.
