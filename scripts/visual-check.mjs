#!/usr/bin/env node
/**
 * Real headless Google Chrome visual + interactive verification suite for ant-canvas.
 * Renders a comprehensive showcase report across:
 *   - All 8 primitives (kpi, bar, column, line, area, scatter w/ Pareto frontier, donut, stack, table w/ databars+heatmap, callout, grid)
 *   - 4 themes: paper (default), neutral, dark, and custom user corporate theme override
 *   - Multilingual / RTL scripts (Arabic, Japanese, Greek, Polish)
 *   - 500-row table sort + filter performance & DOM interaction verification
 *   - Wide (1200px) and narrow mobile/Swarm pane (390px) viewports
 * Saves retina PNGs into $OUT_DIR (default: <os.tmpdir()>/ant-canvas-previews/) for visual inspection.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compileDocument } from "../dist/ant-canvas.esm.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = resolve(ROOT, "dist");
const OUT_DIR = process.env.OUT_DIR ? resolve(process.env.OUT_DIR) : resolve(tmpdir(), "ant-canvas-previews");
mkdirSync(OUT_DIR, { recursive: true });

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
if (!existsSync(CHROME)) {
  console.error("Google Chrome not found at", CHROME);
  process.exit(1);
}

const cssText = readFileSync(resolve(DIST, "ant-canvas.css"), "utf8");
const runtimeJs = readFileSync(resolve(DIST, "ant-canvas.runtime.iife.js"), "utf8");

// Generate 250 realistic rows for table stress + interactive sort/filter test
const regions = ["EMEA", "North America", "APAC", "LATAM"];
const categories = ["Enterprise", "Growth", "Self-Serve", "Services"];
const bigTableRows = Array.from({ length: 250 }, (_, i) => {
  const r = regions[i % regions.length];
  const c = categories[(i * 3) % categories.length];
  const rev = (1200 + ((i * 7919) % 48000)).toFixed(2);
  const delta = (((i % 21) - 7) * 1.4).toFixed(1);
  return `| Account ${String(i + 1).padStart(3, "0")}; ${r} | ${c} | €${Number(rev).toLocaleString("en-US", { minimumFractionDigits: 2 })} | ${Number(delta) >= 0 ? "+" : ""}${delta}% |`;
}).join("\n");

function buildShowcaseMarkdown(themeYaml, titleSuffix) {
  return `---
title: Operations & Performance Review (${titleSuffix})
subtitle: Interactive single-file report generated offline with ant-canvas
author: Analytics Team
date: 2026-12-30
${themeYaml}
---

## Executive Snapshot

\`\`\`canvas
type: kpi
title: Headline Metrics
| Metric | Value | Change | Spark |
| Net Revenue; Q4 actual | €1.42M | +18.4% | 920 980 1040 1120 1280 1420 |
| Median Latency; p50 local | 15.6s | -68.2% | 49 42 36 28 21 15.6 |
| Strict Pass Rate; 865 tasks | 91.0% | +6.4pp | 81 84 86 88 90 91 |
| API Spend; 100% on device | €0.00 | -100% | 119 82 40 12 0 0 |
\`\`\`

\`\`\`canvas
type: callout
tone: positive
title: Key Finding
Running workloads locally cuts wall time by 3.1x on matched hardware while eliminating cloud token spend. Every chart below supports hover tooltips, series toggling, CSV export, and 2x PNG download.
\`\`\`

## Dashboard Grid

\`\`\`canvas
type: grid
columns: 2
title: Speed, Accuracy, and Cost Split
---
type: line
title: Monthly Pass Rate Trend
sub: Strict pass rate (%) across releases
smooth: true
target: 90
target_label: 90% bar
| Month | Local Harness | Baseline |
| Jul | 76.2% | 71.0% |
| Aug | 81.4% | 72.5% |
| Sep | 85.1% | 73.1% |
| Oct | 88.6% | 74.0% |
| Nov | 90.2% | 74.4% |
| Dec | 91.0% | 74.8% |
---
type: donut
title: Compute Mix by Workload
sub: Share of 865 benchmark tasks
| Workload | Tasks |
| Spreadsheets | 370 |
| Data Analysis | 257 |
| Coding | 178 |
| Documents | 60 |
\`\`\`

## Pareto Frontier & Multilingual Bars

\`\`\`canvas
type: scatter
title: Speed vs Accuracy Frontier
sub: Median wall time (s) vs strict pass rate (%), top-left is better
x: Median wall time
y: Strict pass rate
xunit: s
unit: %
frontier: up-left
| Configuration | Wall time | Pass rate | Group |
| Local Default | 15.6s | 95.0% | Local |
| Local Compact | 11.4s | 91.0% | Local |
| Cloud Reference | 24.6s | 85.0% | Cloud |
| Rival A | 35.5s | 88.3% | Rival |
| Rival B | 42.2s | 79.4% | Rival |
| Rival C | 49.0s | 68.3% | Rival |
\`\`\`

\`\`\`canvas
type: bar
title: Multilingual Document Accuracy (العربية · 日本語 · Ελληνικά · Polski)
sub: Strict pass rate (%) by locale, including negative delta baseline
| Locale | Local | Rival |
| Deutsch & Français; EU contracts | 96.7% | 85.0% |
| Polski & Čeština; tax forms | 95.0% | 78.3% |
| العربية; RTL policy deck | 93.3% | 71.7% |
| 日本語; invoice workbook | 91.7% | 76.7% |
| Ελληνικά; budget sheets | 90.0% | 73.3% |
\`\`\`

\`\`\`canvas
type: column
title: Quarterly Revenue by Segment
sub: Stacked thousands (€K)
stacked: true
unit: K
| Quarter | Enterprise | Growth | Self-Serve |
| Q1 | €210 | €95 | €42 |
| Q2 | €265 | €118 | €58 |
| Q3 | €310 | €145 | €71 |
| Q4 | €385 | €180 | €89 |
\`\`\`

\`\`\`canvas
type: stack
title: Hardware Execution Split
sub: Share of operations by processor
| Build | GPU | Neural Engine | CPU |
| v1.4 | 72% | 18% | 10% |
| v1.5 | 64% | 31% | 5% |
\`\`\`

## Interactive Ledger (250 Rows)

\`\`\`canvas
type: table
title: Account Revenue Ledger
sub: Click any header to sort or type to filter
databars: true
heatmap: true
searchable: true
| Account | Segment | Revenue | Growth |
| --- | --- | --- | --- |
${bigTableRows}
\`\`\`
`;
}

const variants = [
  { name: "paper-wide", width: 1200, themeYaml: "theme:\n  preset: paper", label: "Paper Default" },
  { name: "dark-wide", width: 1200, themeYaml: "theme:\n  preset: dark", label: "Dark Mode" },
  {
    name: "custom-brand-wide",
    width: 1200,
    themeYaml:
      'theme:\n  preset: neutral\n  accent: "#7c3aed"\n  font: "Georgia, ui-serif, serif"\n  radius: 12\n  footer: "Acme Corporate Analytics — Confidential"',
    label: "Custom Brand Override",
  },
  { name: "paper-narrow-390", width: 390, themeYaml: "theme:\n  preset: paper", label: "Mobile / Swarm Pane 390px" },
];

for (const v of variants) {
  const html = compileDocument(buildShowcaseMarkdown(v.themeYaml, v.label), { cssText, runtimeJs });
  const htmlPath = resolve(OUT_DIR, `${v.name}.html`);
  const pngPath = resolve(OUT_DIR, `${v.name}.png`);
  writeFileSync(htmlPath, html, "utf8");

  execFileSync(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=2",
      `--window-size=${v.width},4100`,
      `--screenshot=${pngPath}`,
      `file://${htmlPath}`,
    ],
    { stdio: "pipe" }
  );
  console.log(`Captured ${pngPath}`);
}

// Live DOM interaction test via Chrome DevTools Protocol (0 console errors, real sort + filter + legend click!)
const testHtml = readFileSync(resolve(OUT_DIR, "paper-wide.html"), "utf8");
const server = createServer((_, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(testHtml);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const cdpPort = 9222 + Math.floor(Math.random() * 500);
const chromeProc = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    `--remote-debugging-port=${cdpPort}`,
    "--no-first-run",
    "--no-default-browser-check",
    `http://127.0.0.1:${port}/`,
  ],
  { stdio: "ignore" }
);

async function waitForWs() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json`);
      const list = await res.json();
      const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Timed out waiting for Chrome CDP");
}

try {
  const wsUrl = await waitForWs();
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });

  let reqId = 1;
  const pending = new Map();
  const errors = [];

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve: r, reject: j } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) j(new Error(msg.error.message));
      else r(msg.result);
    } else if (msg.method === "Runtime.exceptionThrown") {
      errors.push(msg.params?.exceptionDetails?.text || "Runtime exception");
    } else if (msg.method === "Log.entryAdded" && msg.params?.entry?.level === "error") {
      errors.push(msg.params.entry.text);
    }
  };

  const send = (method, params = {}) =>
    new Promise((r, j) => {
      const id = reqId++;
      pending.set(id, { resolve: r, reject: j });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send("Runtime.enable");
  await send("Log.enable");
  await new Promise((r) => setTimeout(r, 400));

  const evalRes = await send("Runtime.evaluate", {
    returnByValue: true,
    expression: `(() => {
      const cards = document.querySelectorAll("[data-av-root]").length;
      const hydrated = document.querySelectorAll("[data-av-hydrated='1']").length;
      const search = document.querySelector("[data-av-table-search]");
      const countEl = document.querySelector("[data-av-table-count]");
      const beforeCount = countEl ? countEl.textContent : "";

      // Test live table filter + clear button
      search.value = "Account 042";
      search.dispatchEvent(new Event("input", { bubbles: true }));
      const filteredCount = countEl ? countEl.textContent : "";

      const clearBtn = document.querySelector("[data-av-table-clear]");
      const clearVisible = clearBtn ? !clearBtn.hidden : false;
      if (clearBtn) clearBtn.click();
      const restoredCount = countEl ? countEl.textContent : "";

      // Test numeric column sort (Revenue col index 2)
      const revBtn = document.querySelector("th[data-av-sort-col='2'] .av-sort-btn");
      revBtn.click();
      const firstAfterDesc = parseFloat(document.querySelector("tbody tr[data-av-row] td:nth-child(3)").dataset.avVal);
      revBtn.click();
      const firstAfterAsc = parseFloat(document.querySelector("tbody tr[data-av-row] td:nth-child(3)").dataset.avVal);

      // Test legend series toggle
      const legBtn = document.querySelector("[data-av-legend='0']");
      legBtn.click();
      const legPressed = legBtn.getAttribute("aria-pressed");
      legBtn.click();

      // Test header overflow menu -> dark/light theme toggle updates BOTH document and cards
      const menuBtn = document.getElementById("av-doc-menu-btn");
      const menuEl = document.getElementById("av-doc-menu");
      const tBtn = document.getElementById("av-theme-toggle");
      const hasPdfBtn = Boolean(document.getElementById("av-pdf-btn"));
      const hasHtmlBtn = Boolean(document.getElementById("av-html-btn"));
      const cardEl = document.querySelector(".av-card.av-type-table");
      const bgBefore = cardEl ? getComputedStyle(cardEl).backgroundColor : "";
      menuBtn.click();
      const menuOpened = !menuEl.hidden;
      tBtn.click();
      const themeAfter = document.documentElement.dataset.avTheme;
      const bgAfter = cardEl ? getComputedStyle(cardEl).backgroundColor : "";
      menuBtn.click();
      tBtn.click();

      return { cards, hydrated, beforeCount, filteredCount, clearVisible, restoredCount, firstAfterDesc, firstAfterAsc, legPressed, menuOpened, hasPdfBtn, hasHtmlBtn, themeAfter, bgBefore, bgAfter };
    })()`,
  });

  const r = evalRes.result.value;
  console.log("Live Chrome DOM test:", JSON.stringify(r));

  if (errors.length > 0) throw new Error(`Browser console errors: ${errors.join("; ")}`);
  if (r.cards < 8 || r.hydrated !== r.cards) throw new Error(`Hydration mismatch: ${r.hydrated}/${r.cards}`);
  if (r.beforeCount !== "250 rows") throw new Error(`Unexpected initial table count: ${r.beforeCount}`);
  if (r.filteredCount !== "1 of 250") throw new Error(`Filter failed: ${r.filteredCount}`);
  if (!r.clearVisible) throw new Error("Filter clear button did not appear");
  if (r.restoredCount !== "250 rows") throw new Error(`Filter restore failed: ${r.restoredCount}`);
  if (!(r.firstAfterDesc > r.firstAfterAsc)) throw new Error(`Numeric sort failed: desc=${r.firstAfterDesc}, asc=${r.firstAfterAsc}`);
  if (r.legPressed !== "true") throw new Error("Legend toggle failed");
  if (!r.menuOpened || !r.hasPdfBtn || !r.hasHtmlBtn) throw new Error("Header overflow menu missing actions");
  if (r.themeAfter !== "dark") throw new Error(`Theme toggle failed: ${r.themeAfter}`);
  if (!r.bgBefore || r.bgBefore === r.bgAfter) throw new Error(`Theme toggle did not update card surface color: before=${r.bgBefore}, after=${r.bgAfter}`);

  // True 390px mobile viewport emulation check (avoids macOS Chromium min-window-width clamping)
  await send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 1500,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await new Promise((r) => setTimeout(r, 250));
  const mobRes = await send("Runtime.evaluate", {
    returnByValue: true,
    expression: `({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      shellWidth: Math.round(document.querySelector(".av-doc-shell").getBoundingClientRect().width),
      kpiCols: getComputedStyle(document.querySelector(".av-kpi-grid")).gridTemplateColumns.split(" ").length
    })`,
  });
  const mob = mobRes.result.value;
  console.log("Mobile 390px metrics:", JSON.stringify(mob));
  if (mob.scrollWidth > 390) throw new Error(`Mobile 390px horizontal overflow: scrollWidth=${mob.scrollWidth}`);
  if (mob.kpiCols !== 1) throw new Error(`Expected 1-column KPI layout on 390px mobile, got ${mob.kpiCols}`);
  const mobShot = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(resolve(OUT_DIR, "paper-narrow-390.png"), Buffer.from(mobShot.data, "base64"));

  ws.close();
  console.log("PASS: Real Chrome visual + DOM interaction suite passed with 0 console errors.");
} finally {
  chromeProc.kill();
  server.close();
}
