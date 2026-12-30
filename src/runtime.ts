/**
 * Client-side hydration runtime for AntViz cards:
 * - Viewport-clamped hover tooltips
 * - Clickable legend series isolate/toggle
 * - Interactive table sorting (numeric/date/text) + instant search filtering
 * - Standalone SVG download (resolving CSS custom properties inline)
 * - 2x retina PNG export via offscreen Canvas
 * - Copy CSV + View Data source drawer
 * - Flicker-free streaming skeleton for unclosed ```viz fences
 */

import { esc } from "./format.js";

let sharedTooltip: HTMLDivElement | null = null;

function ensureTooltip(): HTMLDivElement | null {
  if (typeof document === "undefined") return null;
  if (sharedTooltip && document.body.contains(sharedTooltip)) return sharedTooltip;
  const el = document.createElement("div");
  el.className = "av-tooltip";
  el.setAttribute("role", "tooltip");
  el.hidden = true;
  document.body.appendChild(el);
  sharedTooltip = el;
  return el;
}

function showTooltip(text: string, clientX: number, clientY: number, rootEl: HTMLElement): void {
  const tip = ensureTooltip();
  if (!tip) return;
  tip.textContent = text;
  tip.dataset.avTheme = rootEl.dataset.avTheme || "light";
  tip.hidden = false;
  const pad = 12;
  const rect = tip.getBoundingClientRect();
  let left = clientX + 14;
  let top = clientY - rect.height - 12;
  if (left + rect.width + pad > window.innerWidth) {
    left = Math.max(pad, clientX - rect.width - 14);
  }
  if (top < pad) {
    top = Math.min(window.innerHeight - rect.height - pad, clientY + 18);
  }
  tip.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
}

function hideTooltip(): void {
  if (sharedTooltip) sharedTooltip.hidden = true;
}

/** Serialize an SVG inside an AntViz card with all computed CSS custom properties resolved inline. */
function serializeStandaloneSvg(card: HTMLElement): { svgText: string; width: number; height: number } | null {
  const svg = card.querySelector<SVGSVGElement>("svg.av-svg");
  if (!svg) return null;

  const cs = getComputedStyle(card);
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");

  const vb = (svg.getAttribute("viewBox") || "").trim().split(/\s+/).map(Number);
  const width = vb.length === 4 && vb[2] > 0 ? vb[2] : Math.max(320, Math.round(svg.getBoundingClientRect().width || 720));
  const height = vb.length === 4 && vb[3] > 0 ? vb[3] : Math.max(180, Math.round(svg.getBoundingClientRect().height || 360));
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));

  // Resolve CSS vars inside inline style/fill/stroke attributes
  const resolveVar = (val: string) =>
    val.replace(/var\((--av-[a-z0-9-]+)\)/gi, (_, name: string) => cs.getPropertyValue(name).trim() || "#1f5a5c");

  clone.querySelectorAll<SVGElement>("*").forEach((node) => {
    for (const attr of ["fill", "stroke", "stop-color", "style"]) {
      const raw = node.getAttribute(attr);
      if (raw && raw.includes("var(")) {
        node.setAttribute(attr, resolveVar(raw));
      }
    }
  });

  const bg = cs.getPropertyValue("--av-surface").trim() || cs.getPropertyValue("--av-bg").trim() || "#ffffff";
  const ink = cs.getPropertyValue("--av-ink").trim() || "#171a19";
  const muted = cs.getPropertyValue("--av-muted").trim() || "#646a67";
  const grid = cs.getPropertyValue("--av-grid").trim() || "#ece8df";
  const border = cs.getPropertyValue("--av-border").trim() || "#e5e0d6";
  const accent = cs.getPropertyValue("--av-accent").trim() || "#1f5a5c";
  const font = cs.getPropertyValue("--av-font").trim() || "sans-serif";
  const mono = cs.getPropertyValue("--av-mono").trim() || "monospace";

  const styleEl = document.createElementNS("http://www.w3.org/2000/svg", "style");
  styleEl.textContent = `
    text { font-family: ${font}; fill: ${ink}; }
    .av-tick, .av-val, .av-val-sm, .av-inbar, .av-donut-total { font-family: ${mono}; }
    .av-tick, .av-cat-sub, .av-axis-title, .av-donut-label { fill: ${muted}; font-size: 11px; }
    .av-cat, .av-cat-x, .av-scatter-label { fill: ${ink}; font-size: 12px; }
    .av-scatter-label.is-strong, .av-val.is-primary { font-weight: 600; }
    .av-val { fill: ${ink}; font-size: 11.5px; }
    .av-val-sm { fill: ${muted}; font-size: 10.5px; }
    .av-val.is-muted { fill: ${muted}; }
    .av-inbar { font-size: 11px; font-weight: 600; }
    .av-direct-label { font-size: 11.5px; font-weight: 600; }
    .av-grid { stroke: ${grid}; stroke-width: 1; }
    .av-grid.is-zero { stroke: ${border}; stroke-width: 1.2; }
    .av-row-sep { stroke: ${grid}; stroke-width: 0.75; }
    .av-plot-frame { stroke: ${border}; stroke-width: 1; }
    .av-target-line { stroke: ${accent}; stroke-width: 1.2; stroke-dasharray: 4 3; opacity: 0.85; }
    .av-target-label { fill: ${accent}; font-size: 10.5px; font-weight: 600; }
    .av-frontier { stroke: ${accent}; stroke-width: 1.6; stroke-dasharray: 5 4; opacity: 0.7; }
    .av-leader { stroke: ${muted}; stroke-width: 0.9; opacity: 0.65; }
    .av-donut-total { font-size: 20px; font-weight: 700; fill: ${ink}; }
    .av-hit { opacity: 0; }
  `;
  clone.insertBefore(styleEl, clone.firstChild);

  const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  bgRect.setAttribute("x", "0");
  bgRect.setAttribute("y", "0");
  bgRect.setAttribute("width", String(width));
  bgRect.setAttribute("height", String(height));
  bgRect.setAttribute("fill", bg);
  clone.insertBefore(bgRect, styleEl.nextSibling);

  const xml = new XMLSerializer().serializeToString(clone);
  return { svgText: `<?xml version="1.0" encoding="UTF-8"?>\n${xml}`, width, height };
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadPng(card: HTMLElement, slug: string): void {
  const ser = serializeStandaloneSvg(card);
  if (!ser) return;
  const scale = 2;
  const pad = 28;
  const titleEl = card.querySelector<HTMLElement>(".av-title");
  const subEl = card.querySelector<HTMLElement>(".av-sub");
  const cs = getComputedStyle(card);
  const bg = cs.getPropertyValue("--av-surface").trim() || cs.getPropertyValue("--av-bg").trim() || "#ffffff";
  const ink = cs.getPropertyValue("--av-ink").trim() || "#171a19";
  const muted = cs.getPropertyValue("--av-muted").trim() || "#646a67";
  const font = cs.getPropertyValue("--av-font").trim() || "sans-serif";

  const titleText = titleEl?.textContent?.trim() || "";
  const subText = subEl?.textContent?.trim() || "";
  const headH = (titleText ? 26 : 0) + (subText ? 20 : 0) + (titleText || subText ? 12 : 0);

  const canvas = document.createElement("canvas");
  canvas.width = (ser.width + pad * 2) * scale;
  canvas.height = (ser.height + headH + pad * 2) * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const img = new Image();
  const svgBlob = new Blob([ser.svgText], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  img.onload = () => {
    ctx.scale(scale, scale);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width / scale, canvas.height / scale);
    let y = pad;
    if (titleText) {
      ctx.fillStyle = ink;
      ctx.font = `600 17px ${font}`;
      ctx.fillText(titleText, pad, y + 16);
      y += 26;
    }
    if (subText) {
      ctx.fillStyle = muted;
      ctx.font = `400 12.5px ${font}`;
      ctx.fillText(subText, pad, y + 13);
      y += 20;
    }
    if (titleText || subText) y += 10;
    ctx.drawImage(img, pad, y, ser.width, ser.height);
    URL.revokeObjectURL(url);
    canvas.toBlob((pngBlob) => {
      if (pngBlob) triggerDownload(pngBlob, `${slug}.png`);
    }, "image/png");
  };
  img.onerror = () => URL.revokeObjectURL(url);
  img.src = url;
}

function flashButton(btn: HTMLButtonElement, label: string): void {
  const span = btn.querySelector("span");
  if (!span) return;
  const prev = span.textContent;
  span.textContent = label;
  btn.classList.add("is-done");
  setTimeout(() => {
    span.textContent = prev;
    btn.classList.remove("is-done");
  }, 1400);
}

/** Hydrate a single rendered AntViz card element with all interactive behaviors. */
export function hydrateCard(card: HTMLElement): void {
  if (card.dataset.avHydrated === "1") return;
  card.dataset.avHydrated = "1";

  // 1. Hover tooltips on SVG marks
  card.addEventListener("pointermove", (ev) => {
    const target = (ev.target as Element | null)?.closest<SVGElement | HTMLElement>("[data-tip]");
    if (!target) {
      hideTooltip();
      return;
    }
    const text = target.getAttribute("data-tip");
    if (text) showTooltip(text, ev.clientX, ev.clientY, card);
  });
  card.addEventListener("pointerleave", () => hideTooltip());

  // 2. Legend series highlight / isolate toggle
  let activeSeries: string | null = null;
  card.querySelectorAll<HTMLButtonElement>("[data-av-legend]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = btn.dataset.avLegend || null;
      activeSeries = activeSeries === idx ? null : idx;
      card.querySelectorAll<HTMLButtonElement>("[data-av-legend]").forEach((b) => {
        const match = activeSeries !== null && b.dataset.avLegend === activeSeries;
        b.setAttribute("aria-pressed", String(match));
        b.classList.toggle("is-dimmed", activeSeries !== null && !match);
      });
      card.querySelectorAll<Element>("[data-series-idx]").forEach((el) => {
        const sIdx = el.getAttribute("data-series-idx");
        el.classList.toggle("is-dimmed", activeSeries !== null && sIdx !== activeSeries);
      });
    });
  });

  // 3. Toolbar actions (SVG, PNG, CSV, View Data)
  card.querySelectorAll<HTMLButtonElement>("[data-av-action]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const action = btn.dataset.avAction;
      const slug = card.dataset.avSlug || "chart";
      if (action === "svg") {
        const ser = serializeStandaloneSvg(card);
        if (ser) {
          triggerDownload(new Blob([ser.svgText], { type: "image/svg+xml;charset=utf-8" }), `${slug}.svg`);
          flashButton(btn, "Saved");
        }
      } else if (action === "png") {
        downloadPng(card, slug);
        flashButton(btn, "Saved");
      } else if (action === "csv") {
        const csv = card.dataset.avCsv || "";
        if (!csv) return;
        try {
          await navigator.clipboard.writeText(csv);
          flashButton(btn, "Copied");
        } catch {
          triggerDownload(new Blob([csv], { type: "text/csv;charset=utf-8" }), `${slug}.csv`);
          flashButton(btn, "Saved");
        }
      } else if (action === "source") {
        const drawer = card.querySelector<HTMLElement>(".av-source");
        if (!drawer) return;
        drawer.hidden = !drawer.hidden;
        btn.setAttribute("aria-pressed", String(!drawer.hidden));
      }
    });
  });

  // 4. Interactive table sorting + instant filtering
  const table = card.querySelector<HTMLTableElement>("[data-av-table]");
  if (table) {
    const tbody = table.tBodies[0];
    const searchInput = card.querySelector<HTMLInputElement>("[data-av-table-search]");
    const countEl = card.querySelector<HTMLElement>("[data-av-table-count]");
    const emptyRow = tbody?.querySelector<HTMLTableRowElement>("[data-av-table-empty]");
    const dataRows = Array.from(tbody?.querySelectorAll<HTMLTableRowElement>("tr[data-av-row]") || []);

    let sortCol = -1;
    let sortDir: 1 | -1 = 1;

    const applyFilter = () => {
      const q = (searchInput?.value || "").trim().toLowerCase();
      let shown = 0;
      for (const tr of dataRows) {
        const hay = tr.dataset.avSearch || "";
        const match = !q || hay.includes(q);
        tr.hidden = !match;
        if (match) shown++;
      }
      if (countEl) countEl.textContent = `${shown} of ${dataRows.length}`;
      if (emptyRow) emptyRow.hidden = shown > 0;
    };

    if (searchInput) {
      searchInput.addEventListener("input", applyFilter);
    }

    table.querySelectorAll<HTMLTableCellElement>("th[data-av-sort-col]").forEach((th) => {
      const colIdx = Number(th.dataset.avSortCol);
      const sortType = th.dataset.avSortType || "text";
      const btn = th.querySelector<HTMLButtonElement>(".av-sort-btn");
      (btn || th).addEventListener("click", () => {
        if (sortCol === colIdx) {
          sortDir = sortDir === 1 ? -1 : 1;
        } else {
          sortCol = colIdx;
          sortDir = sortType === "num" ? -1 : 1; // Numbers sort high-to-low first
        }
        table.querySelectorAll<HTMLTableCellElement>("th[data-av-sort-col]").forEach((other) => {
          const isCur = Number(other.dataset.avSortCol) === sortCol;
          other.dataset.avSortDir = isCur ? (sortDir === 1 ? "asc" : "desc") : "";
          other.setAttribute("aria-sort", isCur ? (sortDir === 1 ? "ascending" : "descending") : "none");
        });

        const sorted = [...dataRows].sort((a, b) => {
          const ca = a.cells[colIdx]?.dataset.avVal ?? "";
          const cb = b.cells[colIdx]?.dataset.avVal ?? "";
          if (sortType === "num") {
            const na = Number.parseFloat(ca);
            const nb = Number.parseFloat(cb);
            const aOk = Number.isFinite(na);
            const bOk = Number.isFinite(nb);
            if (aOk && bOk) return (na - nb) * sortDir;
            if (aOk) return -1;
            if (bOk) return 1;
          }
          return ca.localeCompare(cb, undefined, { numeric: true, sensitivity: "base" }) * sortDir;
        });

        if (tbody) {
          for (const tr of sorted) tbody.appendChild(tr);
          if (emptyRow) tbody.appendChild(emptyRow);
        }
      });
    });
  }
}

/** Hydrate every unhydrated AntViz card inside a container (or the whole document). */
export function hydrateAll(root: ParentNode = document): void {
  if (typeof document === "undefined") return;
  root.querySelectorAll<HTMLElement>("[data-av-root]").forEach(hydrateCard);
}

/**
 * Flicker-free streaming placeholder while an LLM is mid-generation on an unclosed ```viz block.
 */
export function renderStreamingSkeleton(partialSource: string): string {
  const titleMatch = partialSource.match(/^title:\s*(.+)$/m);
  const typeMatch = partialSource.match(/^type:\s*(.+)$/m);
  const title = titleMatch ? titleMatch[1].trim() : "Building visual...";
  const kind = typeMatch ? typeMatch[1].trim() : "chart";
  const rowCount = partialSource.split("\n").filter((l) => l.trim().startsWith("|")).length;
  const status = rowCount > 1 ? `${kind} · ${rowCount - 1} rows streaming` : `${kind} · streaming`;

  return (
    `<div class="av-card av-streaming" aria-busy="true">` +
      `<div class="av-head">` +
        `<div class="av-head-copy">` +
          `<div class="av-title">${esc(title)}</div>` +
          `<div class="av-sub">${esc(status)}</div>` +
        `</div>` +
      `</div>` +
      `<div class="av-skel-bars">` +
        `<div class="av-skel-bar" style="width:82%"></div>` +
        `<div class="av-skel-bar" style="width:64%"></div>` +
        `<div class="av-skel-bar" style="width:49%"></div>` +
      `</div>` +
    `</div>`
  );
}
