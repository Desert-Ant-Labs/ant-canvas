import assert from "node:assert/strict";
import test from "node:test";
import {
  compileDocument,
  contrastRatio,
  contrastingInk,
  deriveSeriesFromAccent,
  parseDocumentFrontmatter,
  parseViz,
  renderCanvas,
  renderStreamingSkeleton,
  resolveTheme,
  validateViz,
} from "../dist/ant-canvas.esm.js";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DIST = resolve(dirname(fileURLToPath(import.meta.url)), "../dist");

test("parser handles currencies, accounting negatives, percentages, units, and nulls", () => {
  const spec = parseViz(`
type: table
title: Q4 P&L Summary

| Category | Revenue | Delta | Latency |
| --- | --- | --- | --- |
| Cloud; EU West | €15,559.19 | +14.2% | 26.6s |
| Refunds | (€1,240.50) | -3.1% | n/a |
| Enterprise | $1.42M | **+28.4%** | 5.1GB |
`);
  assert.equal(spec.type, "table");
  assert.equal(spec.rows.length, 3);
  assert.equal(spec.rows[0].label, "Cloud");
  assert.equal(spec.rows[0].sub, "EU West");
  assert.equal(spec.rows[0].cells[0].value, 15559.19);
  assert.equal(spec.rows[0].cells[0].isCurrency, true);
  assert.equal(spec.rows[1].cells[0].value, -1240.5);
  assert.equal(spec.rows[1].cells[2].value, null);
  assert.equal(spec.rows[2].cells[0].value, 1420000);
  assert.equal(spec.rows[2].cells[1].bold, true);
});

test("parser accepts inline CSV and JSON array inputs", () => {
  const csvSpec = parseViz(`
type: bar
title: Revenue by Region
Region,Q1,Q2
"North, EU",120,145
APAC,90,112
`);
  assert.equal(csvSpec.rows.length, 2);
  assert.equal(csvSpec.rows[0].label, "North, EU");
  assert.equal(csvSpec.rows[0].cells[1].value, 145);

  const jsonSpec = parseViz(`
type: line
title: Monthly Active
[{"Month":"Jan","Users":1200},{"Month":"Feb","Users":1650}]
`);
  assert.equal(jsonSpec.rows.length, 2);
  assert.equal(jsonSpec.rows[1].cells[0].value, 1650);
});

test("validateViz returns clear line-numbered errors for malformed blocks", () => {
  const badType = validateViz("type: bogus\n| A | B |\n| 1 | 2 |");
  assert.equal(badType.valid, false);
  assert.match(badType.issues[0].message, /Unknown chart type/);

  const noData = validateViz("type: bar\ntitle: Empty\n| A | B |");
  assert.equal(noData.valid, false);
  assert.match(noData.issues[0].message, /header row and at least one data row/);

  const nonNum = validateViz("type: scatter\n| Item | X | Y |\n| A | foo | bar |");
  assert.equal(nonNum.valid, false);
  assert.match(nonNum.issues[0].message, /numeric X and Y/);
});

test("theme cascade overrides preset, fonts, accent, and guarantees WCAG contrast", () => {
  const t = resolveTheme([
    { preset: "paper" },
    { accent: "#2563eb", font: "Georgia, serif", radius: 12 },
    { footer: "Acme Internal" },
  ]);
  assert.equal(t.accent, "#2563eb");
  assert.equal(t.font, "Georgia, serif");
  assert.equal(t.radius, 12);
  assert.equal(t.footer, "Acme Internal");
  assert.equal(t.series.length, 9);
  assert.equal(t.series[0], "#2563eb");

  // Named muted palettes and explicit role overrides (primary / secondary / tertiary / others)
  const slate = resolveTheme([{ preset: "dark", palette: "slate" }]);
  assert.equal(slate.palette, "slate");
  assert.equal(slate.series.length, 9);
  const customRoles = resolveTheme([{ primary: "#112233", secondary: "#445566", tertiary: "#778899", others: ["#aaaaaa", "#cccccc"] }]);
  assert.equal(customRoles.series[0], "#112233");
  assert.equal(customRoles.series[1], "#445566");
  assert.equal(customRoles.series[2], "#778899");
  assert.equal(customRoles.series[3], "#aaaaaa");
  assert.equal(customRoles.series[4], "#cccccc");

  // WCAG contrast solver guarantees readable text on both light and dark custom colors
  assert.equal(contrastingInk("#ffff00"), "#111413");
  assert.equal(contrastingInk("#111413"), "#ffffff");
  assert.ok(contrastRatio("#111413", "#ffff00") > 12);

  // CSS injection attempts are rejected cleanly
  const safe = resolveTheme([{ accent: "red; background:url(javascript:alert(1))", font: "Inter; } body{}" }]);
  assert.equal(safe.accent, "#1c1b18");
  assert.ok(!safe.font.includes(";"));

  // Single-accent derivation returns 9 distinct colors
  const derived = deriveSeriesFromAccent("#7c3aed", false);
  assert.equal(new Set(derived).size, 9);
});

test("every primitive renders clean, XSS-escaped markup", () => {
  const blocks = [
    `type: kpi\ntitle: Key Metrics\n| Metric | Value | Change | Spark |\n| Revenue | €15,559 | +14.2% | 10 12 11 15 18 |\n| Churn | 1.8% | -0.4pp | 2.4 2.2 2.1 1.9 1.8 |`,
    `type: bar\ntitle: Latency\ntarget: 25\nunit: s\n| Arm | Median |\n| Fast | 15.6s |\n| Slow | 49.0s |\n| Delta | -4.2s |`,
    `type: column\ntitle: Quarterly\nstacked: true\n| Quarter | Core | Addons |\n| Q1 | 40 | 12 |\n| Q2 | 55 | 18 |`,
    `type: line\ntitle: Accuracy over time\nsmooth: true\n| Week | Local | Cloud |\n| W1 | 72% | 85% |\n| W2 | 84% | 85% |\n| W3 | 91% | 86% |`,
    `type: area\ntitle: Memory\n| Step | RAM |\n| 1 | 4.2GB |\n| 2 | 5.1GB |`,
    `type: scatter\ntitle: Speed vs Quality\nx: Time\ny: Score\nxunit: s\nunit: %\nfrontier: up-left\n| Model | Time | Score | Group |\n| A | 15s | 95% | Us |\n| B | 35s | 88% | Other |\n| C | 40s | 82% | Other |`,
    `type: donut\ntitle: Budget Share\n| Bucket | Spend |\n| Eng | €400K |\n| Ops | €200K |\n| Sales | €150K |\n| Legal | €50K |\n| Travel | €30K |\n| Misc | €20K |`,
    `type: stack\ntitle: Device Split\n| Build | GPU | CPU |\n| v1 | 80 | 20 |\n| v2 | 92 | 8 |`,
    `type: table\ntitle: Leaderboard\ndatabars: true\nheatmap: true\n| Model | Score | Size |\n| A | **96.7%** | 5.6GB |\n| B | 88.3% | 15.4GB |`,
    `type: callout\ntone: positive\ntitle: Takeaway\nLocal execution saved €119 across 865 runs.`,
    `type: grid\ncolumns: 2\ntitle: Dashboard\n---\ntype: kpi\n| M | V |\n| Total | 42 |\n---\ntype: bar\ntitle: Split\n| A | V |\n| X | 10 |\n| Y | 20 |`,
  ];

  for (const b of blocks) {
    const html = renderCanvas(b, { throwOnError: true });
    assert.ok(html.includes("av-card"), `Expected av-card for:\n${b}`);
    assert.ok(!html.includes("desertant.com"), "User documents must not carry desertant.com watermark by default");
  }

  // Swarm-style Copy & Save menus + aligned Markdown & TSV attributes on tables and charts
  const tblHtml = renderCanvas(`type: table\ntitle: Sales\n| Region | Rev |\n| --- | --- |\n| EU | €120 |`);
  assert.ok(tblHtml.includes('data-av-action="copy-table"'));
  assert.ok(tblHtml.includes('data-av-menu-trigger="more"'));
  assert.ok(tblHtml.includes('data-av-action="save-csv"'));
  assert.ok(tblHtml.includes('data-av-action="copy-png"'));
  assert.ok(tblHtml.includes('data-av-action="copy-table"'));
  assert.ok(tblHtml.includes("data-av-md="));
  assert.ok(tblHtml.includes("data-av-tsv="));

  // XSS escaping test
  const xssHtml = renderCanvas(`
type: bar
title: <script>alert(1)</script>
| Label | Value |
| <img src=x onerror=alert(1)> | 42 |
`);
  assert.ok(!xssHtml.includes("<script>"));
  assert.ok(!xssHtml.includes("<img src=x"));
  assert.ok(xssHtml.includes("&lt;script&gt;"));
});

test("streaming skeleton renders safely on partial unclosed blocks", () => {
  const skel = renderStreamingSkeleton("type: bar\ntitle: Sales\n| Region | Rev |\n| EU | 100");
  assert.ok(skel.includes("av-streaming"));
  assert.ok(skel.includes("Sales"));
});

test("standalone HTML document compiler embeds frontmatter theme, stays 100% offline, and sanitizes links", () => {
  const md = `---
title: Q4 Revenue Review
subtitle: Regional breakdown and forecast
author: Finance Team
date: 2026-12-30
theme:
  preset: neutral
  accent: "#7c3aed"
  font: "Inter, sans-serif"
  footer: "Confidential - Acme Corp"
---

## Overview

Revenue rose **14.2%** with [internal link](#breakdown) and [bad link](javascript:alert(1)).

\`\`\`canvas
type: kpi
| Metric | Value | Change |
| Revenue | €15,559 | +14.2% |
| Orders | 26 | +4 |
\`\`\`

## Breakdown

\`\`\`chart
type: bar
title: Revenue by Region
| Region | Total |
| EMEA | €8,400 |
| NA | €5,159 |
| APAC | €2,000 |
\`\`\`

## Raw Ledger

| Region | Revenue |
| --- | --- |
| EMEA | €8,400 |
| NA | €5,159 |
`;

  const fm = parseDocumentFrontmatter(md);
  assert.equal(fm.meta.title, "Q4 Revenue Review");
  assert.equal(fm.meta.theme?.accent, "#7c3aed");
  assert.equal(fm.meta.theme?.footer, "Confidential - Acme Corp");

  const cssText = readFileSync(resolve(DIST, "ant-canvas.css"), "utf8");
  const runtimeJs = readFileSync(resolve(DIST, "ant-canvas.runtime.iife.js"), "utf8");
  const html = compileDocument(md, { cssText, runtimeJs });

  assert.ok(html.startsWith("<!doctype html>"));
  assert.ok(html.includes("--av-accent:#7c3aed"));
  assert.ok(html.includes("Confidential - Acme Corp"));
  assert.ok(html.includes("av-doc-toc"), "Should include TOC for 3 h2 headings");
  assert.ok(html.includes('property="og:title"'), "Should include Open Graph title tag");
  assert.ok(html.includes('name="twitter:card"'), "Should include Twitter Card meta tag");
  assert.ok(!html.includes("javascript:alert"), "Must block javascript: URLs");
  assert.ok(!/https?:\/\/cdn\.|fonts\.googleapis\.com|unpkg\.com|jsdelivr\.net/i.test(html), "Must have zero external CDN references");
});

test("grid parses child panels with or without a leading --- divider", () => {
  const withoutLeading = `
type: grid
columns: 2

type: line
title: Trend
| Month | Value |
| Jan | 10 |
| Feb | 20 |

---

type: donut
title: Mix
| Segment | Share |
| Core | 70 |
| New | 30 |
`;
  const parsed = validateViz(withoutLeading);
  assert.equal(parsed.valid, true, JSON.stringify(parsed.issues));
  assert.equal(parsed.spec.type, "grid");
  assert.equal(parsed.spec.columns, 2);
  assert.equal(parsed.spec.children.length, 2);
  assert.equal(parsed.spec.children[0].type, "line");
  assert.equal(parsed.spec.children[1].type, "donut");
});

test("dist/ant-canvas.bundle.js never contains a literal closing script tag", () => {
  const bundle = readFileSync(resolve(DIST, "ant-canvas.bundle.js"), "utf8");
  assert.ok(!/<\/script>/i.test(bundle), "bundle JS must never contain literal </script>");
});

test("ant-canvas-mcp stdio server exposes validate_canvas and render_report", async () => {
  const { execFileSync } = await import("node:child_process");
  const reqs = [
    JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
    JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "validate_canvas", arguments: { source: "type: bar\n| A | B |\n| X | 10 |" } },
    }),
    JSON.stringify({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "render_report", arguments: { markdown: "# Test\n\n```canvas\ntype: bar\n| A | B |\n| X | 10 |\n```" } },
    }),
  ].join("\n") + "\n";

  const out = execFileSync(process.execPath, [resolve(DIST, "..", "bin/ant-canvas-mcp.mjs")], {
    input: reqs,
    encoding: "utf8",
  });
  const lines = out.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.length, 4);
  assert.equal(lines[1].result.tools.length, 2);
  assert.equal(JSON.parse(lines[2].result.content[0].text).valid, true);
  const rendered = JSON.parse(lines[3].result.content[0].text);
  assert.equal(rendered.ok, true);
  assert.equal(rendered.canvas_blocks, 1);
  assert.ok(rendered.html.startsWith("<!doctype html>"));
});

test("small-model resilience: JSON object specs, quoted headers, type aliases, data: wrapper, and outer-pipe-less tables", () => {
  // 1. JSON object spec (common for small JSON-tuned models)
  const jsonSpec = JSON.stringify({
    type: "bar_chart",
    title: "Latency by Model",
    unit: "s",
    data: [
      { Model: "Qwen 9B", Time: 15.6 },
      { Model: "Rival", Time: 49.0 },
    ],
  });
  const r1 = validateViz(jsonSpec);
  assert.equal(r1.valid, true, JSON.stringify(r1.issues));
  assert.equal(r1.spec.type, "bar");
  assert.equal(r1.spec.rows.length, 2);

  // 2. Quoted headers, stacked_bar alias, stray `data:` line, and table without outer pipes
  const messy = `
chart: "stacked_bar"
title: "Quarterly Mix"
unit: "%"
data:
Region | Core | Expansion
--- | --- | ---
EMEA | 65 | 35
US | 58 | 42
`;
  const r2 = validateViz(messy);
  assert.equal(r2.valid, true, JSON.stringify(r2.issues));
  assert.equal(r2.spec.type, "bar");
  assert.equal(r2.spec.stacked, true);
  assert.equal(r2.spec.title, "Quarterly Mix");
  assert.equal(r2.spec.rows.length, 2);

  // 3. Graceful fallback when a small model tags a text-only table as `type: bar`
  const textOnlyBar = `type: bar\n| Option | Owner |\n| --- | --- |\n| Alpha | Alice |\n| Beta | Bob |`;
  const strictRes = validateViz(textOnlyBar);
  assert.equal(strictRes.valid, false);
  const renderedFallback = renderCanvas(textOnlyBar);
  assert.ok(renderedFallback.includes('data-av-type="table"'), "renderCanvas should degrade gracefully to a table");

  // 4. Currency code `unit: EUR` formats compact ticks cleanly as €100K instead of 100,000EUR
  const eurChart = renderCanvas(`type: bar\nunit: EUR\n| Region | Q4 |\n| --- | --- |\n| EMEA | 342000 |\n| US | 318000 |`);
  assert.ok(eurChart.includes("€100K") || eurChart.includes("€200K"), "EUR unit should format compact euro ticks");
  assert.ok(!eurChart.includes("0EUR"), "EUR unit should never concatenate raw 0EUR");
});

test("RendererRegistry + small-model auto-fixes: transposed line, KPI placeholders, duplicate H1, compound units", async () => {
  const { registerRenderer, getRenderer, listRenderers } = await import(resolve(DIST, "ant-canvas.esm.js"));
  assert.ok(listRenderers().includes("bar"));
  registerRenderer("custom_test", () => `<div class="custom-ok">ok</div>`);
  assert.ok(typeof getRenderer("custom_test") === "function");

  // 1. Transposed 1-row horizontal line chart auto-transposes into a connected path
  const horizLine = renderCanvas(`
type: line
title: Quarterly Revenue
unit: K EUR
| Metric | Q1 | Q2 | Q3 | Q4 |
| --- | --- | --- | --- | --- |
| Revenue | 621 | 706 | 774 | 937 |
`);
  assert.ok(horizLine.includes('class="av-line"'), "Should connect points across Q1..Q4 instead of vertical dots");
  assert.ok(horizLine.includes("Q1") && horizLine.includes("Q4"));
  assert.ok(horizLine.includes("\u20ac"), "Compound unit 'K EUR' should render € currency symbol");

  // 2. KPI placeholder "-" does not render a red negative pill
  const kpiHtml = renderCanvas(`
type: kpi
| Metric | Value | Delta | Note |
| Total Target | 845K EUR | - | - |
`);
  assert.ok(!kpiHtml.includes("is-negative"), "Placeholder '-' must not render as negative delta pill");
  assert.ok(!kpiHtml.includes("av-kpi-sub"), "Placeholder '-' must not render as subtitle");

  // 3. Duplicate leading H1 matching YAML frontmatter title is deduplicated
  const dupDoc = compileDocument(`---\ntitle: Q4 Sales Report\n---\n\n# Q4 Sales Report\n\nBody text.`);
  assert.ok(!dupDoc.includes("<h1 id="), "Matching leading # H1 should be stripped when frontmatter title exists");

  // 4. Compound unit 'K EUR' formats bar value labels cleanly
  const barEur = renderCanvas(`
type: bar
title: Q4 Revenue
unit: K EUR
| Region | Revenue |
| EMEA | 342 |
`);
  assert.ok(barEur.includes("\u20ac342K"), "Bar label should format '342' with unit 'K EUR' as €342K");

  // 5. Grid child panels tolerate accidental nested ```canvas fences and ### headings before type:
  const messyGrid = validateViz(`
type: grid
columns: 2
title: Reliability
---
### Median MTTR trend
type: line
title: Median MTTR (min)
| Month | MTTR |
| Jul | 46 |
| Dec | 18 |
---
\`\`\`canvas
type: donut
title: Severity Mix
| Severity | Count |
| SEV1 | 2 |
| SEV2 | 4 |
\`\`\`
`);
  assert.equal(messyGrid.valid, true, JSON.stringify(messyGrid.issues));
  assert.equal(messyGrid.spec.children.length, 2);
  assert.equal(messyGrid.spec.children[0].type, "line");
  assert.equal(messyGrid.spec.children[1].type, "donut");

  // 6. Near-duplicate leading H1 is deduplicated and percent cells stay percent under currency unit
  const nearDup = compileDocument(`---\ntitle: Engineering Reliability Review — Jul–Dec 2026\n---\n\n# Engineering Reliability Review\n\nBody.`);
  assert.ok(!nearDup.includes("<h1 id="), "Prefix-matching leading H1 should be stripped");
  const mixedBar = renderCanvas(`type: bar\nunit: €K\n| Region | Revenue | Achievement |\n| EMEA | 342 | +10.3% |`);
  assert.ok(mixedBar.includes("+10.3%") && !mixedBar.includes("\u20ac+10.3%K"), "Percent cell must not be wrapped in currency unit");

  // 7. Snake_case headers humanize by default and respect raw_labels: true
  const humSpec = validateViz(`type: line\nx: Memory_GB\ny: Pass_Rate_Pct\n| Month | On_Device_USD | Self_Hosted_GPU_USD |\n| M1 | 0 | 980 |\n| M2 | 0 | 1960 |`);
  assert.equal(humSpec.valid, true);
  assert.deepEqual(humSpec.spec.headers, ["On Device USD", "Self Hosted GPU USD"]);
  assert.equal(humSpec.spec.xLabel, "Memory GB");
  assert.equal(humSpec.spec.yLabel, "Pass Rate %");

  const rawSpec = validateViz(`type: table\nraw_labels: true\n| Incident_ID | Root_Cause |\n| INC-1 | timeout |`);
  assert.equal(rawSpec.valid, true);
  assert.equal(rawSpec.spec.rowHeader, "Incident_ID");
  assert.deepEqual(rawSpec.spec.headers, ["Root_Cause"]);

  // 8. Simplified light (Paper default) / dark surface presets
  const lightTheme = resolveTheme([{ preset: "light" }]);
  assert.equal(lightTheme.bg, "#fbfaf4");
  assert.equal(lightTheme.isDark, false);
  const darkTheme = resolveTheme([{ preset: "dark" }]);
  assert.equal(darkTheme.isDark, true);
});

test("flow diagram renderer handles LR/TB, groups, shapes, tones, chained arrows, cycles, and Mermaid tolerance", async () => {
  const { validateViz, renderCanvas } = await import(resolve(DIST, "ant-canvas.esm.js"));

  const src = `
type: flow
title: Local Agent Pipeline
direction: lr
---
User((User)) -> UI[Web Chat]
group Local Runtime {
  UI -> Server[da serve; localhost | accent]: HTTPS
  Server -> Router{Needs Tool?}
  Router -> LLM[Local Model | accent]: KV cache
  Router -> Tools[Sandbox Runner | positive] -> Store[(SQLite)]
  Tools --> Router: compact summary
}
LLM -> UI: SSE stream
`;
  const v = validateViz(src);
  assert.equal(v.valid, true, JSON.stringify(v.issues));
  assert.equal(v.spec.type, "flow");
  assert.equal(v.spec.flowGraph.nodes.length, 7);
  assert.equal(v.spec.flowGraph.groups.length, 1);
  assert.equal(v.spec.flowGraph.groups[0].title, "Local Runtime");
  assert.ok(v.spec.flowGraph.edges.some((e) => e.from === "Tools" && e.to === "Router" && e.style === "dashed"));

  const html = renderCanvas(src);
  assert.ok(html.includes('data-av-type="flow"'));
  assert.ok(html.includes("av-flow-group-title"));
  assert.ok(html.includes("Local Runtime"));
  assert.ok(html.includes("av-flow-edge-label"));
  assert.ok(html.includes("HTTPS"));
  assert.ok(html.includes('data-av-flow-node="Server"'));

  // Mermaid-habit tolerance (no explicit `type: flow`, `flowchart TD`, `-->|label|`)
  const mermaidish = `
flowchart TD
A[Request] -->|parse| B[Validate]
B --> C((Done))
`;
  const mv = validateViz(mermaidish);
  assert.equal(mv.valid, true, JSON.stringify(mv.issues));
  assert.equal(mv.spec.type, "flow");
  assert.equal(mv.spec.direction, "tb");
  assert.equal(mv.spec.flowGraph.nodes.length, 3);
  assert.equal(mv.spec.flowGraph.edges[0].label, "parse");

  // XSS escaping in flow node labels
  const xssFlow = renderCanvas(`type: flow\nA[<script>alert(1)</script>] -> B[Safe]`);
  assert.ok(!xssFlow.includes("<script>alert(1)</script>"));
});

test("Scratchpad validator, SVG normalizer, whitespace-tolerant patcher, and strict-CSP HTML builder", async () => {
  const {
    validateScratchpad,
    normalizeScratchpadSvg,
    patchScratchpadContent,
    buildScratchpadHtml,
  } = await import(resolve(DIST, "ant-canvas.esm.js"));

  // 1. Validation catches external CDN URLs, unclosed tags, and raw canvas fences in HTML
  const badCdn = validateScratchpad({
    kind: "html",
    content: `<script src="https://cdn.jsdelivr.net/npm/chart.js"></script><div>Hi</div>`,
  });
  assert.equal(badCdn.valid, false);
  assert.ok(badCdn.issues[0].message.includes("External http(s)"));

  const badSvg = validateScratchpad({ kind: "svg", content: `<svg><circle cx="10" cy="10" r="5"/>` });
  assert.equal(badSvg.valid, false);
  assert.ok(badSvg.issues[0].message.includes("Unclosed <svg>"));

  const badFence = validateScratchpad({
    kind: "html",
    content: "<div>```canvas\ntype: bar\n```</div>",
  });
  assert.equal(badFence.valid, false);

  const okCanvas = validateScratchpad({
    kind: "canvas",
    content: "type: flow\nA[Input] -> B[Output]",
  });
  assert.equal(okCanvas.valid, true);

  // 2. SVG normalization auto-injects xmlns and viewBox
  const normSvg = normalizeScratchpadSvg(`<svg width="400" height="200"><rect width="400" height="200"/></svg>`);
  assert.ok(normSvg.includes('xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(normSvg.includes('viewBox="0 0 400 200"'));

  // 3. Whitespace-tolerant incremental patching
  const orig = `<div class="card">\n    <h2>Title</h2>\n    <input type="range" max="50">\n</div>`;
  const patched = patchScratchpadContent(orig, [
    { old_string: `  <input type="range" max="50">`, new_string: `    <input type="range" max="100">` },
  ]);
  assert.equal(patched.ok, true);
  assert.equal(patched.applied, 1);
  assert.ok(patched.content.includes('max="100"'));

  const missing = patchScratchpadContent(orig, [{ old_string: "nonexistent", new_string: "x" }]);
  assert.equal(missing.ok, false);

  // 4. buildScratchpadHtml injects strict CSP, design kit, AntSketch bridge, and theme vars
  const htmlDoc = buildScratchpadHtml(
    { kind: "html", title: "Compound Calculator", content: `<div class="card"><h1>Calculator</h1></div>` },
    { theme: { preset: "dark", palette: "sage" } }
  );
  assert.ok(htmlDoc.includes("default-src 'none'"));
  assert.ok(htmlDoc.includes('data-theme="dark"'));
  assert.ok(htmlDoc.includes("window.AntSketch"));
  assert.ok(htmlDoc.includes("av-scratchpad-kit"));
  assert.ok(htmlDoc.includes("Compound Calculator"));

  const svgDoc = buildScratchpadHtml(
    { kind: "svg", title: "Diagram", content: `<svg width="320" height="180"><circle cx="50" cy="50" r="30"/></svg>` },
    { theme: { preset: "light" } }
  );
  assert.ok(svgDoc.includes("sp-svg-stage"));
  assert.ok(svgDoc.includes('viewBox="0 0 320 180"'));
});

test("Swarm 0.3.6 feedback fixes: narrow width layout, SVG sort arrows, YAML object list KPI, transparent dark bg, untitled table", async () => {
  const { validateViz, renderCanvas, resolveTheme } = await import(resolve(DIST, "ant-canvas.esm.js"));

  // 1. Narrow container width lays out SVG at 310px instead of scaling 720px down to 6px text
  const narrowBar = renderCanvas(`type: bar\n| Region | Sales |\n| EMEA | 340 |\n| US | 290 |`, { width: 310 });
  assert.ok(narrowBar.includes('viewBox="0 0 310 '), `Expected 310px viewBox, got: ${narrowBar.slice(0, 400)}`);

  const narrowLine = renderCanvas(`type: line\n| Month | Rev |\n| Jan | 10 |\n| Feb | 20 |`, { width: 310 });
  assert.ok(narrowLine.includes('viewBox="0 0 310 '));

  // 2. Table sort indicator uses inline SVG, never Unicode emoji U+2195
  const tbl = renderCanvas(`type: table\n| Name | Score |\n| Alpha | 95 |\n| Beta | 88 |`);
  assert.ok(tbl.includes("av-sort-svg"));
  assert.ok(!tbl.includes("↕"));

  // 3. YAML list KPI block (Inkling-2-Mini format) parses cleanly without splitting "$14,800" on commas
  const yamlKpi = `
type: kpi
- label: Rent
  value: $14,800
  delta: +4%
- label: Payroll
  value: $42,000
  delta: -2%
`;
  const kv = validateViz(yamlKpi);
  assert.equal(kv.valid, true, JSON.stringify(kv.issues));
  assert.equal(kv.spec.rows.length, 2);
  assert.equal(kv.spec.rows[0].label, "Rent");
  assert.equal(kv.spec.rows[0].cells[0].text, "$14,800");
  assert.equal(kv.spec.rows[0].cells[1].text, "+4%");

  // 4. Non-hex bg ("transparent") with preset "dark" preserves isDark === true
  const transDark = resolveTheme([{ preset: "dark", bg: "transparent" }]);
  assert.equal(transDark.isDark, true);
  assert.equal(transDark.ink, "#f2f3ef");

  // 5. Untitled table uses floating toolbar (.av-head--floating) instead of an empty header strip
  assert.ok(tbl.includes("av-head--floating"));
});

test("security & architecture regressions: chained flow colon, named palette, CSP comment bypass, SVG % width, 1-arg helpers", async () => {
  const {
    validateViz,
    validateScratchpad,
    normalizeScratchpadSvg,
    buildScratchpadHtml,
    AntCanvas,
  } = await import(resolve(DIST, "ant-canvas.esm.js"));

  // 1. Chained flow with colon edge label keeps all 3 nodes and 2 edges
  const chain = validateViz(`type: flow\nUser((User)) -> API[Gateway | accent]: HTTPS -> DB[(Store)]`);
  assert.equal(chain.valid, true, JSON.stringify(chain.issues));
  assert.equal(chain.spec.flowGraph.nodes.length, 3);
  assert.deepEqual(chain.spec.flowGraph.nodes.map((n) => n.id), ["User", "API", "DB"]);
  assert.equal(chain.spec.flowGraph.edges.length, 2);
  assert.equal(chain.spec.flowGraph.edges[0].label, "HTTPS");

  // 2. Named palette (`palette: focus`) populates spec.theme.palette
  const focused = validateViz(`type: bar\npalette: focus\n| Model | Latency |\n| Desert Ant | 18 |\n| Rival | 42 |`);
  assert.equal(focused.valid, true);
  assert.equal(focused.spec.theme?.palette, "focus");

  // 3. CSP comment bypass & forbidden navigation vectors are neutralized
  const commentAttack = buildScratchpadHtml({
    kind: "html",
    title: "Bypass Test",
    content: `<!-- <head> --><html><head></head><body><div>Payload</div></body></html>`,
  });
  const cspIdx = commentAttack.indexOf("http-equiv=\"Content-Security-Policy\"");
  const commentIdx = commentAttack.indexOf("<!--");
  assert.ok(cspIdx > 0, "CSP meta tag must exist");
  assert.ok(commentIdx === -1 || cspIdx < commentIdx, "CSP must appear before any untrusted comment");
  assert.ok(commentAttack.includes("form-action 'none'"));
  assert.ok(commentAttack.includes("base-uri 'none'"));
  assert.ok(commentAttack.includes("worker-src 'none'"));

  assert.equal(validateScratchpad({ kind: "html", content: `<meta http-equiv="refresh" content="0;url=https://evil.test">` }).valid, false);
  assert.equal(validateScratchpad({ kind: "html", content: `<img src="//evil.test/track.gif">` }).valid, false);
  assert.equal(validateScratchpad({ kind: "html", content: `<script src=https://evil.test/x.js></script>` }).valid, false);

  // 4. normalizeScratchpadSvg ignores percentage width and preserves $ tokens
  const pctSvg = normalizeScratchpadSvg(`<svg width="100%" height="100%" aria-label="$50"><rect width="10" height="10"/></svg>`);
  assert.ok(pctSvg.includes('viewBox="0 0 720 420"'), `Should not build 100x100 viewBox from 100%: ${pctSvg}`);
  assert.ok(pctSvg.includes('aria-label="$50"'));

  // 5. 1-arg imperative helpers accept rows/columns and labels/values cleanly
  const barFromRows = AntCanvas.bar({ title: "Memory", unit: "GB", columns: ["Item", "GB"], rows: [["Weights", 5.0], ["KV", 1.2]] });
  assert.equal(typeof barFromRows, "string");
  assert.ok(barFromRows.includes("Memory") && barFromRows.includes("Weights"));

  const barFromLabels = AntCanvas.bar({ title: "Latency", labels: ["Desert Ant", "Rival"], values: [18, 42] });
  assert.ok(barFromLabels.includes("Desert Ant") && barFromLabels.includes("42"));

  // 6. 4B-model flow resilience: ID-less shapes, combo `((A)) [Sub]`, and reused category IDs
  const idless = validateViz(`type: flow\n((Voice Note)) -> [Transcribe | accent] -> {PII Check} -> [(Summary)]`);
  assert.equal(idless.valid, true, JSON.stringify(idless.issues));
  assert.equal(idless.spec.flowGraph.nodes.length, 4);
  assert.deepEqual(
    idless.spec.flowGraph.nodes.map((n) => n.shape),
    ["circle", "box", "diamond", "db"]
  );
  assert.equal(idless.spec.flowGraph.nodes[1].tone, "accent");

  const combo = validateViz(`type: flow\n((VoiceNote)) [Input] -> [Summary]`);
  assert.equal(combo.valid, true);
  assert.equal(combo.spec.flowGraph.nodes[0].shape, "circle");
  assert.equal(combo.spec.flowGraph.nodes[0].label, "VoiceNote");
  assert.equal(combo.spec.flowGraph.nodes[0].sub, "Input");

  const reusedCat = validateViz(`type: flow\nUser[Record] -> Service[Transcribe] -> Service[Redact] -> DB[(Store)]`);
  assert.equal(reusedCat.valid, true);
  assert.equal(reusedCat.spec.flowGraph.nodes.length, 4);
  assert.deepEqual(
    reusedCat.spec.flowGraph.nodes.map((n) => n.label),
    ["Record", "Transcribe", "Redact", "Store"]
  );
  assert.equal(reusedCat.spec.flowGraph.edges.some((e) => e.from === e.to), false);

  // Forward bare ref followed by explicit label still merges into 1 node
  const fwdRef = validateViz(`type: flow\nA -> API\nAPI[Gateway | accent] -> DB`);
  assert.equal(fwdRef.valid, true);
  assert.equal(fwdRef.spec.flowGraph.nodes.length, 3);
  assert.equal(fwdRef.spec.flowGraph.nodes.find((n) => n.id === "API")?.label, "Gateway");

  // 7. Fuzzy quote/whitespace scratchpad patch + closest-lines error hint
  const { patchScratchpadContent } = await import(resolve(DIST, "ant-canvas.esm.js"));
  const fuzzyPatch = patchScratchpadContent(`<div class="card">\n  <h2 id='hdr'>Old   Title</h2>\n</div>`, [
    { old_string: `<h2 id="hdr">Old Title</h2>\n`, new_string: `<h2 id="hdr">New Title</h2>` },
  ]);
  assert.equal(fuzzyPatch.ok, true, fuzzyPatch.error);
  assert.ok(fuzzyPatch.content.includes("New Title"));

  const missPatch = patchScratchpadContent(`<div class="card">\n  <h2>Compound Interest Calculator</h2>\n</div>`, [
    { old_string: `<h1>Compound Interest Simulator</h1>`, new_string: `<h1>Savings</h1>` },
  ]);
  assert.equal(missPatch.ok, false);
  assert.ok(missPatch.error.includes("Closest lines:") && missPatch.error.includes("L2:"));

  // 8. validateScratchpad catches JS syntax errors in inline <script> without executing code
  const badJs = validateScratchpad({
    kind: "html",
    content: `<div class="card"></div><script>for (let i = 0 i < 10 i++) { console.log(i); }</script>`,
  });
  assert.equal(badJs.valid, false);
  assert.ok(badJs.issues.some((it) => /JavaScript syntax error/i.test(it.message)));

  const goodJs = validateScratchpad({
    kind: "html",
    content: `<div class="card"></div><script>const x = 1; for (let i = 0; i < 10; i++) { void i; }</script>`,
  });
  assert.equal(goodJs.valid, true, JSON.stringify(goodJs.issues));

  // 9. Line chart compact direct label formats unrounded floats cleanly
  const { renderCanvas } = await import(resolve(DIST, "ant-canvas.esm.js"));
  const lineHtml = renderCanvas(`type: line\ntitle: Growth\nunit: USD\n| Year | Total |\n| 1 | 100000 |\n| 2 | 1710339.358116 |`);
  assert.ok(lineHtml.includes(">$1.7M</text>"), `Expected compact $1.7M direct label in line chart: ${lineHtml.slice(-400)}`);
});

test("declarative kind='app': YAML + JSON + presets, nested const shadowing, syntax-only host validation, and strict-CSP HTML build", async () => {
  const { parseAppSpec, validateScratchpad, buildScratchpadHtml } = await import(resolve(DIST, "ant-canvas.esm.js"));

  const yamlApp = `title: Local LLM Memory Estimator
subtitle: Estimate RAM needed for weights and KV cache
reset: true
presets:
  - label: 9B Q4
    params: 9
    bits: 4
  - label: 35B Q4
    params: 35
    bits: 4
controls:
  - id: params
    label: Model Size
    min: 1
    max: 70
    step: 1
    value: 9
    unit: B
  - id: bits
    label: Quantization
    options: [2, 4, 8, 16]
    value: 4
    unit: -bit
  - id: flash
    label: Flash Attention
    type: toggle
    value: "false"
---
const weights = params * (bits / 8) * 1.08;
const kv = params * (flash ? 0.01 : 0.025) * 4;
const total = weights + kv + 0.8;
return {
  kpis: [
    { label: "Total RAM", value: total.toFixed(1) + " GB", hero: true },
    { label: "Weights", value: weights.toFixed(1) + " GB" }
  ],
  chart: { type: "bar", title: "Breakdown", unit: "GB", labels: ["Weights", "KV"], values: [weights, kv] }
};`;

  const parsed = parseAppSpec(yamlApp);
  assert.ok(parsed.spec);
  assert.equal(parsed.spec.controls.length, 3);
  assert.equal(parsed.spec.controls[0].type, "range");
  assert.equal(parsed.spec.controls[1].type, "segmented");
  assert.equal(parsed.spec.controls[2].type, "toggle");
  assert.equal(parsed.spec.controls[2].value, false, 'quoted "false" must parse as boolean false');
  assert.equal(parsed.spec.presets.length, 2);

  const valid = validateScratchpad({ kind: "app", content: yamlApp });
  assert.equal(valid.valid, true, JSON.stringify(valid.issues));

  // Rewriting `const <ctrlId> = ...` to `var` lets small models write `const modelSize = Number(modelSize)` with zero TDZ/SyntaxError
  const shadowOk = validateScratchpad({
    kind: "app",
    content: `title: Shadow\ncontrols:\n  - id: modelSize\n    min: 1\n    max: 70\n    value: 9\nconst modelSize = Number(modelSize);\nreturn { kpis: [{ label: "Size", value: modelSize + "B" }] };`,
  });
  assert.equal(shadowOk.valid, true, JSON.stringify(shadowOk.issues));
  assert.ok(parseAppSpec(`controls:\n  - id: modelSize\n    min: 1\n    max: 70\n    value: 9\n---\nconst modelSize = Number(modelSize);\nreturn { kpis: [] };`).spec.compute.includes("var modelSize ="));

  // Host validation MUST be syntax-only (never executes untrusted JS on host)
  let ranOnHost = false;
  globalThis.__ANT_CANVAS_SHOULD_NOT_RUN = () => { ranOnHost = true; };
  try {
    const noExec = validateScratchpad({
      kind: "app",
      content: `controls:\n  - id: x\n    min: 1\n    max: 10\n    value: 5\n---\n({}).constructor.constructor("globalThis.__ANT_CANVAS_SHOULD_NOT_RUN()")();\nreturn { kpis: [{ label: "X", value: x }] };`,
    });
    assert.equal(noExec.valid, true);
    assert.equal(ranOnHost, false, "validateScratchpad MUST NOT execute untrusted app JS on host");
  } finally {
    delete globalThis.__ANT_CANVAS_SHOULD_NOT_RUN;
  }

  // Genuine unrepairable syntax error & missing return are caught cleanly
  const badSyntax = validateScratchpad({
    kind: "app",
    content: `controls:\n  - id: x\n    min: 1\n    max: 10\n    value: 5\n---\nconst y = (1 + ;\nreturn { kpis: [] };`,
  });
  assert.equal(badSyntax.valid, false);
  assert.ok(badSyntax.issues.some((i) => /App JS syntax error/i.test(i.message)));

  const noReturn = validateScratchpad({
    kind: "app",
    content: `controls:\n  - id: x\n    min: 1\n    max: 10\n    value: 5\n---\nconst y = x * 2;`,
  });
  assert.equal(noReturn.valid, false);

  // JSON object form also works cleanly
  const jsonApp = JSON.stringify({
    title: "Quick Tip",
    controls: [{ id: "bill", label: "Bill", min: 10, max: 500, value: 100, prefix: "$" }],
    compute: `return { kpis: [{ label: "Tip 20%", value: usd(bill * 0.2) }] };`,
  });
  const validJson = validateScratchpad({ kind: "app", content: jsonApp });
  assert.equal(validJson.valid, true, JSON.stringify(validJson.issues));

  // Strict-CSP HTML output embeds __compute with zero eval and presets
  const html = buildScratchpadHtml({ kind: "app", title: "VRAM", content: yamlApp }, { theme: { preset: "dark" }, preferDark: true });
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes("function __compute(__s,__fmt,__usd)"));
  assert.ok(html.includes('id="sp-app-root"'));
  assert.ok(html.includes("9B Q4"));
  assert.ok(html.includes('data-av-theme="dark"'));
});

test("declarative kind=app resilience: Gemma for-loops, destructuring, camelCase aliases, nested presets, prefix cleanup, 2D values", async () => {
  const { validateScratchpad, buildScratchpadHtml, line } = await import("../dist/ant-canvas.esm.js");
  // 1. Gemma 4 missing semicolons inside classic for-loop header + nested params presets + stray non-currency prefix
  const gemmaSpec = [
    "title: Compound Stress",
    "controls:",
    "  - id: model_size",
    "    label: Model Size",
    "    min: 1",
    "    max: 70",
    "    value: 9",
    "    prefix: B",
    "    unit: B",
    "  - id: context_k",
    "    label: Context",
    "    min: 4",
    "    max: 128",
    "    value: 8",
    "    prefix: k",
    "    unit: tokens",
    "  - id: flash_attention",
    "    label: Flash Attention",
    "    type: toggle",
    "    value: true",
    "presets:",
    '  - label: "9B Q4"',
    '    params: {"model_size":9,"context_k":16,"flash_attention":true}',
    "---",
    "const { model_size } = state;",
    "const labels = [], vals = [];",
    "for (let y = 0 y <= 5 y++) {",
    "  labels.push('Yr ' + y);",
    "  vals.push(modelSize * (flashAttention ? 0.8 : 1.0) + y);",
    "}",
    "return { kpis: [{ label: 'Cost', value: fmt(vals[5], 'currency'), hero: true }, { label: 'Safe', value: fmt(vals[5], -3) }], chart: { type: 'line', labels, values: [vals, vals.map(v => v * 1.2)] } };",
  ].join("\n");

  const check = validateScratchpad({ kind: "app", content: gemmaSpec });
  assert.equal(check.valid, true, JSON.stringify(check.issues));

  const html = buildScratchpadHtml({ kind: "app", title: "Compound Stress", content: gemmaSpec });
  // Presets under `params: {...}` were preserved
  assert.ok(html.includes('"label":"9B Q4"'), "nested params preset must survive");
  assert.ok(html.includes('"model_size":9'), "nested params preset values must map");
  // Non-currency prefixes cleaned up (no B7B or k4 tokens)
  assert.ok(!html.includes('"prefix":"B"'), "non-currency prefix B must be cleared");
  assert.ok(html.includes('"unit":"k tokens"'), "k prefix merged into k tokens unit");
  // CamelCase aliases bound
  assert.ok(html.includes("var modelSize=__s.model_size;"), "camelCase alias modelSize bound");
  assert.ok(html.includes("var flashAttention=__s.flash_attention;"), "camelCase alias flashAttention bound");
  // Repaired for-loop has semicolons
  assert.ok(html.includes("for (let y = 0; y <= 5; y++)"), "for-loop semicolons repaired");
  // Destructuring rewritten to var
  assert.ok(html.includes("var { model_size } = state;"), "destructuring rewritten to var");

  // 2. Imperative 2D values array pivots cleanly into multi-series line chart
  const multiSvg = line({
    title: "Cloud vs Local",
    unit: "$",
    labels: ["M1", "M2", "M3"],
    values: [[100, 200, 300], [500, 500, 500]],
    series: ["Cloud", "Local"],
  });
  assert.ok(typeof multiSvg === "string" && multiSvg.includes("<svg") && multiSvg.includes("Cloud") && multiSvg.includes("Local"));

  // 3. Reassigned `const` auto-promoted to `let`, `const fmt` shadowing allowed, `document.getElementById` rejected with variable list
  const constReassign = validateScratchpad({
    kind: "app",
    content: [
      "controls:",
      "  - id: modelSize",
      "    min: 1",
      "    max: 70",
      "    value: 9",
      "presets:",
      "  - label: Big",
      "    model_size: 70",
      "---",
      "const fmt = (v) => v.toFixed(1);",
      "const acc = 0;",
      "for (let i = 0; i < 3; i++) { acc += modelSize; }",
      "return { kpis: [{ label: 'Sum', value: fmt(acc) }] };",
    ].join("\n"),
  });
  assert.equal(constReassign.valid, true, JSON.stringify(constReassign.issues));
  const constHtml = buildScratchpadHtml({
    kind: "app",
    title: "Test",
    content: [
      "controls:",
      "  - id: modelSize",
      "    min: 1",
      "    max: 70",
      "    value: 9",
      "presets:",
      "  - label: Big",
      "    model_size: 70",
      "---",
      "const acc = 0;",
      "acc += modelSize;",
      "return { kpis: [{ label: 'Sum', value: acc }] };",
    ].join("\n"),
  });
  assert.ok(constHtml.includes("let acc = 0;"), "reassigned const must promote to let");
  assert.ok(constHtml.includes('"modelSize":70'), "snake_case preset key maps to camelCase control id");

  const domBad = validateScratchpad({
    kind: "app",
    content: "controls:\n  - id: rate\n    min: 1\n    max: 10\n    value: 5\n---\nconst r = document.getElementById('rate').value;\nreturn { kpis: [{ label: 'R', value: r }] };",
  });
  assert.equal(domBad.valid, false);
  assert.ok(domBad.issues.some((i) => i.message.includes("document.getElementById") && i.message.includes("rate")));

  // 4. Double currency prevention ($22.5K$ -> $22.5K)
  const dollarLine = renderCanvas("type: line\nunit: $\n| Year | Value |\n| --- | --- |\n| Yr 1 | $10,000 |\n| Yr 2 | $22,500 |");
  assert.ok(!dollarLine.includes("K$"), "currency unit must not double-suffix");

  // 5. YAML grid: 2 + panels: object-list form parses into a valid 2-panel grid
  const yamlGrid = validateViz([
    "grid: 2",
    "panels:",
    "  - type: kpi",
    "    title: System Health",
    "    metrics:",
    "      - Metric: Latency",
    "        Value: 18ms",
    "      - Metric: Memory",
    "        Value: 2.5GB",
    "  - type: bar",
    "    title: Comparison",
    "    data:",
    "      - Category: Mobile",
    "        Value: 22ms",
    "      - Category: Desktop",
    "        Value: 14ms",
  ].join("\n"));
  assert.equal(yamlGrid.valid, true, JSON.stringify(yamlGrid.issues));
  assert.equal(yamlGrid.spec?.type, "grid");
  assert.equal(yamlGrid.spec?.children?.length, 2);

  // 6. Top-level named function auto-invocation (e.g. Ministral 3B `function forecast(points, team) { ... }`),
  //    Unicode Greek question mark `\u037e` normalization, and inline missing semicolon between declarations
  const wrappedFn = validateScratchpad({
    kind: "app",
    content: [
      "controls:",
      "  - id: backlog_points",
      "    min: 50",
      "    max: 500",
      "    value: 200",
      "  - id: team_size",
      "    min: 1",
      "    max: 10",
      "    value: 4",
      "---",
      "function forecast(backlog_points, team_size) {",
      "  const a = backlog_points / team_size const b = Math.ceil(a)\u037e",
      "  return { kpis: [{ label: 'Sprints', value: b }] };",
      "}",
    ].join("\n"),
  });
  assert.equal(wrappedFn.valid, true, JSON.stringify(wrappedFn.issues));
  const wrappedHtml = buildScratchpadHtml({
    kind: "app",
    title: "Forecast",
    content: [
      "controls:",
      "  - id: backlog_points",
      "    min: 50",
      "    max: 500",
      "    value: 200",
      "  - id: team_size",
      "    min: 1",
      "    max: 10",
      "    value: 4",
      "---",
      "function forecast(backlog_points, team_size) {",
      "  const a = backlog_points / team_size const b = Math.ceil(a)\u037e",
      "  return { kpis: [{ label: 'Sprints', value: b }] };",
      "}",
    ].join("\n"),
  });
  assert.ok(wrappedHtml.includes("return forecast(backlog_points, team_size);"), "must auto-invoke top-level named compute function");
  assert.ok(!wrappedHtml.includes("\u037e"), "must normalize Greek question mark to ASCII semicolon");

  // Multi-function / helper + top-level block MUST NOT be mis-unwrapped into calling helper()
  const helperPlusBlock = buildScratchpadHtml({
    kind: "app",
    title: "Helper",
    content: "controls:\n  - id: rate\n    min: 1\n    max: 10\n    value: 5\n---\nfunction pct(v) { return v + '%'; }\nif (rate > 0) { return { kpis: [{ label: 'Rate', value: pct(rate) }] }; }",
  });
  assert.ok(!helperPlusBlock.includes("return pct("), "helper + top-level block must not auto-invoke helper");

  // Destructured object param passes `state` rather than splitting on comma
  const destructuredFn = buildScratchpadHtml({
    kind: "app",
    title: "Destructured",
    content: "controls:\n  - id: a\n    min: 1\n    max: 10\n    value: 2\n  - id: b\n    min: 1\n    max: 10\n    value: 3\n---\nfunction calc({ a, b }) { return { kpis: [{ label: 'Sum', value: a + b }] }; }",
  });
  assert.ok(destructuredFn.includes("return calc(state);"), "destructured single-object param must pass state");
});

test("Swarm 0.4.0 feedback: narrow-pane flow auto-tb + 11px min-width floor and lower-is-better KPI deltas", () => {
  // 1. 6-rank LR flow in a 310pt pane flips to TB and sets min-width to keep node labels >= 11px
  const sixRankFlow = [
    "type: flow",
    "direction: lr",
    "---",
    "A[Capture] -> B[Transcribe] -> C[Redact] -> D[Summarize] -> E[Index] -> F[(Store)]",
  ].join("\n");
  const wideHtml = renderCanvas(sixRankFlow, { width: 1200 });
  const narrowHtml = renderCanvas(sixRankFlow, { width: 290 });
  const vbWide = wideHtml.match(/av-flow-svg"\s+viewBox="0 0 (\d+) (\d+)"/);
  const vbNarrow = narrowHtml.match(/av-flow-svg"\s+viewBox="0 0 (\d+) (\d+)"/);
  assert.ok(vbWide && vbNarrow);
  assert.ok(Number(vbWide[1]) > Number(vbWide[2]), "wide pane keeps horizontal LR layout");
  assert.ok(Number(vbNarrow[2]) > Number(vbNarrow[1]), "narrow 290px pane auto-flips 6-rank LR flow to vertical TB");
  assert.ok(/min-width:\d+px/.test(narrowHtml), "flow SVG emits min-width floor to keep text >= 11px");

  // TB-flipped flow must center its nodes symmetrically inside the SVG viewBox (no artificial 320px right pad)
  const narrowW = Number(vbNarrow[1]);
  const nodeCenters = [...narrowHtml.matchAll(/<text class="av-flow-label" x="([\d.]+)"/g)].map((m) => Number(m[1]));
  assert.ok(nodeCenters.length === 6, "all 6 flow nodes rendered");
  for (const cx of nodeCenters) {
    assert.ok(
      Math.abs(cx - narrowW / 2) <= 1,
      `TB flow node label x=${cx} must sit centered in viewBox width=${narrowW} (center=${narrowW / 2})`
    );
  }
  assert.ok(narrowW < 240, `single-column TB flow viewBox width (${narrowW}) should stay tight, not padded to 320`);

  // TB flow with a long forward edge label stays centered without clipping left/right
  const labeledTb = renderCanvas(
    "type: flow\ndirection: tb\n---\nA[Start] -->|authenticated streaming payload| B[Done]",
    { width: 290 }
  );
  const vbLabeled = labeledTb.match(/av-flow-svg"\s+viewBox="0 0 (\d+) (\d+)"/);
  assert.ok(vbLabeled);
  const labeledW = Number(vbLabeled[1]);
  const edgeLabelBg = labeledTb.match(/av-flow-edge-bg" x="([-\d.]+)" y="[^"]+" width="([\d.]+)"/);
  assert.ok(edgeLabelBg);
  assert.ok(Number(edgeLabelBg[1]) >= 16, `TB edge label x=${edgeLabelBg[1]} must stay inside left margin`);
  assert.ok(
    Number(edgeLabelBg[1]) + Number(edgeLabelBg[2]) <= labeledW - 16,
    `TB edge label right edge must stay inside viewBox width=${labeledW}`
  );

  // TB self-loop with a long label stays centered without clipping left or padding right
  const selfLoopTb = renderCanvas(
    "type: flow\ndirection: tb\n---\nA[Retry] -> A: exponential backoff retry loop",
    { width: 290 }
  );
  const vbSelf = selfLoopTb.match(/av-flow-svg"\s+viewBox="0 0 (\d+) (\d+)"/);
  assert.ok(vbSelf);
  const selfW = Number(vbSelf[1]);
  const selfNodeX = selfLoopTb.match(/<text class="av-flow-label" x="([\d.]+)"/);
  const selfBg = selfLoopTb.match(/av-flow-edge-bg" x="([-\d.]+)" y="[^"]+" width="([\d.]+)"/);
  assert.ok(selfNodeX && selfBg);
  assert.ok(Math.abs(Number(selfNodeX[1]) - selfW / 2) <= 1, "TB self-loop node stays centered");
  assert.ok(Number(selfBg[1]) >= 16, `TB self-loop label x=${selfBg[1]} must not clip left`);
  assert.ok(Number(selfBg[1]) + Number(selfBg[2]) <= selfW - 16, `TB self-loop label must fit inside viewBox width=${selfW}`);

  // 2. Lower-is-better KPI deltas (latency, memory, cost, error) color negative deltas green and positive red,
  //    while higher-is-better metrics (revenue, savings) stay standard and explicit Better/Tone column overrides cleanly.
  const kpiHtml = renderCanvas([
    "type: kpi",
    "| Metric | Value | Delta | Better |",
    "| --- | --- | --- | --- |",
    "| First token | 18ms | -20ms | |",
    "| Memory | 2.5GB | -1.2GB | |",
    "| Error rate | 2.1% | +0.6% | |",
    "| Cost savings | $14K | +$3K | |",
    "| Custom metric | 42 | -5 | lower |",
    "| Flat metric | 10 | 0% | |",
  ].join("\n"));
  assert.ok(kpiHtml.includes('is-positive">-20ms</span>'), "First token -20ms must be positive");
  assert.ok(kpiHtml.includes('is-positive">-1.2GB</span>'), "Memory -1.2GB must be positive");
  assert.ok(kpiHtml.includes('is-negative">+0.6%</span>'), "Error rate +0.6% must be negative");
  assert.ok(kpiHtml.includes('is-positive">+$3K</span>'), "Cost savings +$3K must stay positive");
  assert.ok(kpiHtml.includes('is-positive">-5</span>'), "Explicit Better=lower column must invert sign");
  assert.ok(kpiHtml.includes('is-neutral">0%</span>'), "Zero delta must be neutral");
});
