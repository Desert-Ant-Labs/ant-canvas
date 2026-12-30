/**
 * Client-side hydration runtime for AntCanvas cards:
 * - Viewport-clamped hover tooltips
 * - Clickable legend series isolate/toggle
 * - Interactive table sorting (numeric/date/text) + instant search filtering
 * - Swarm-style Copy & Save menus:
 *     Copy Image (2x PNG to clipboard for BOTH charts AND tables!)
 *     Copy Table (aligned monospaced Markdown + HTML table for Excel/Sheets/Numbers!)
 *     Copy CSV / Save CSV / Save PNG (2x) / Save SVG / View Source Data
 * - Flicker-free streaming skeleton for unclosed ```canvas fences
 */

import { esc } from "./format.js";

let sharedTooltip: HTMLDivElement | null = null;
let globalMenuListenerBound = false;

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

function closeAllMenus(except?: HTMLElement | null): void {
  if (typeof document === "undefined") return;
  document.querySelectorAll<HTMLElement>("[data-av-menu]").forEach((m) => {
    if (m !== except) m.hidden = true;
  });
  document.querySelectorAll<HTMLButtonElement>("[data-av-menu-trigger]").forEach((b) => {
    const menu = b.parentElement?.querySelector<HTMLElement>("[data-av-menu]");
    b.setAttribute("aria-expanded", String(Boolean(menu && !menu.hidden)));
  });
}

function bindGlobalMenuClose(): void {
  if (globalMenuListenerBound || typeof document === "undefined") return;
  globalMenuListenerBound = true;
  document.addEventListener("click", (ev) => {
    if (!(ev.target as Element | null)?.closest(".av-menu-wrap")) {
      closeAllMenus();
    }
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") closeAllMenus();
  });
}

/** Serialize an SVG inside an AntCanvas card with all computed CSS custom properties resolved inline. */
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

  const resolveVar = (val: string) =>
    val.replace(/var\((--av-[a-z0-9-]+)\)/gi, (_, name: string) => cs.getPropertyValue(name).trim() || "#1c525d");

  clone.querySelectorAll<SVGElement>("*").forEach((node) => {
    for (const attr of ["fill", "stroke", "stop-color", "style"]) {
      const raw = node.getAttribute(attr);
      if (raw && raw.includes("var(")) {
        node.setAttribute(attr, resolveVar(raw));
      }
    }
  });

  const bg = cs.getPropertyValue("--av-surface").trim() || cs.getPropertyValue("--av-bg").trim() || "#fefdfa";
  const ink = cs.getPropertyValue("--av-ink").trim() || "#0e1113";
  const muted = cs.getPropertyValue("--av-muted").trim() || "#5f6368";
  const grid = cs.getPropertyValue("--av-grid").trim() || "#efeee7";
  const border = cs.getPropertyValue("--av-border").trim() || "#e6e4dc";
  const accent = cs.getPropertyValue("--av-accent").trim() || "#1c525d";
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
    .av-target-label { fill: ${accent}; font-size: 10.5px; font-weight: 600; paint-order: stroke; stroke: ${bg}; stroke-width: 4px; stroke-linejoin: round; }
    .av-frontier { stroke: ${accent}; stroke-width: 1.6; stroke-dasharray: 5 4; opacity: 0.7; }
    .av-leader { stroke: ${muted}; stroke-width: 0.9; opacity: 0.65; }
    .av-donut-total { font-size: 20px; font-weight: 700; fill: ${ink}; }
    .av-flow-label { font-size: 12.5px; font-weight: 600; }
    .av-flow-sub { font-size: 10.5px; font-family: ${mono}; }
    .av-flow-edge-label { font-size: 10.5px; font-weight: 500; fill: ${muted}; }
    .av-flow-group-title { font-size: 10px; font-weight: 650; letter-spacing: 0.06em; text-transform: uppercase; fill: ${muted}; }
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

/**
 * Render an HTML table (or KPI card) cleanly onto a 2x Canvas matching Swarm's TableImage:
 * crisp header fill, hairline row rules, right-aligned monospace numerals, and card title.
 */
function renderTableOrKpiToPngBlob(card: HTMLElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    const cs = getComputedStyle(card);
    const bg = cs.getPropertyValue("--av-bg").trim() || "#fbfaf4";
    const surface = cs.getPropertyValue("--av-surface").trim() || "#fefdfa";
    const ink = cs.getPropertyValue("--av-ink").trim() || "#0e1113";
    const muted = cs.getPropertyValue("--av-muted").trim() || "#5f6368";
    const border = cs.getPropertyValue("--av-border").trim() || "#e6e4dc";
    const accent = cs.getPropertyValue("--av-accent").trim() || "#1c525d";
    const font = cs.getPropertyValue("--av-font").trim() || "sans-serif";
    const mono = cs.getPropertyValue("--av-mono").trim() || "monospace";

    const title = card.querySelector<HTMLElement>(".av-title")?.textContent?.trim() || "";
    const sub = card.querySelector<HTMLElement>(".av-sub")?.textContent?.trim() || "";
    const table = card.querySelector<HTMLTableElement>("[data-av-table]");

    const scale = 2;
    const pad = 26;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return resolve(null);

    if (table) {
      const ths = Array.from(table.querySelectorAll<HTMLTableCellElement>("thead th"));
      const visibleTrs = Array.from(table.querySelectorAll<HTMLTableRowElement>("tbody tr[data-av-row]"))
        .filter((tr) => !tr.hidden)
        .slice(0, 60);
      const headers = ths.map((th) => (th.querySelector("span")?.textContent || th.textContent || "").trim());
      const isNum = ths.map((th) => th.classList.contains("is-num"));
      const rows = visibleTrs.map((tr) =>
        Array.from(tr.cells).map((td) => ({
          text: (td.textContent || "").replace(/\s+/g, " ").trim(),
          best: td.classList.contains("is-best"),
        }))
      );

      ctx.font = `600 12px ${font}`;
      const colWidths = headers.map((h, c) => {
        let w = ctx.measureText(h).width + 24;
        ctx.font = isNum[c] ? `500 12.5px ${mono}` : `400 12.5px ${font}`;
        for (const r of rows) {
          w = Math.max(w, Math.min(260, ctx.measureText(r[c]?.text || "").width + 24));
        }
        return Math.ceil(w);
      });

      const tableW = Math.max(360, colWidths.reduce((a, b) => a + b, 0));
      const rowH = 34;
      const headRowH = 36;
      const titleH = (title ? 24 : 0) + (sub ? 18 : 0) + (title || sub ? 14 : 0);
      const totalW = tableW + pad * 2;
      const totalH = titleH + headRowH + rows.length * rowH + pad * 2;

      canvas.width = totalW * scale;
      canvas.height = totalH * scale;
      ctx.scale(scale, scale);

      ctx.fillStyle = surface;
      ctx.fillRect(0, 0, totalW, totalH);

      let y = pad;
      if (title) {
        ctx.fillStyle = ink;
        ctx.font = `600 16px ${font}`;
        ctx.fillText(title, pad, y + 15);
        y += 24;
      }
      if (sub) {
        ctx.fillStyle = muted;
        ctx.font = `400 12px ${font}`;
        ctx.fillText(sub, pad, y + 12);
        y += 18;
      }
      if (title || sub) y += 14;

      // Header row fill (Swarm style)
      ctx.fillStyle = bg;
      ctx.fillRect(pad, y, tableW, headRowH);
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad, y + headRowH);
      ctx.lineTo(pad + tableW, y + headRowH);
      ctx.stroke();

      let x = pad;
      headers.forEach((h, c) => {
        ctx.fillStyle = muted;
        ctx.font = `600 11.5px ${font}`;
        ctx.textAlign = isNum[c] ? "right" : "left";
        ctx.fillText(h, isNum[c] ? x + colWidths[c] - 12 : x + 12, y + 22);
        x += colWidths[c];
      });
      y += headRowH;

      rows.forEach((r, rIdx) => {
        let rx = pad;
        r.forEach((cell, c) => {
          ctx.fillStyle = cell.best ? accent : ink;
          ctx.font = `${cell.best ? "700" : "400"} 12.5px ${isNum[c] ? mono : font}`;
          ctx.textAlign = isNum[c] ? "right" : "left";
          const tx = isNum[c] ? rx + colWidths[c] - 12 : rx + 12;
          ctx.fillText(cell.text.slice(0, 42), tx, y + 21);
          rx += colWidths[c];
        });
        if (rIdx < rows.length - 1) {
          ctx.strokeStyle = border;
          ctx.lineWidth = 0.75;
          ctx.beginPath();
          ctx.moveTo(pad, y + rowH);
          ctx.lineTo(pad + tableW, y + rowH);
          ctx.stroke();
        }
        y += rowH;
      });
      ctx.textAlign = "left";
      return canvas.toBlob((b) => resolve(b), "image/png");
    }

    // KPI tiles snapshot
    const tiles = Array.from(card.querySelectorAll<HTMLElement>(".av-kpi-tile"));
    if (!tiles.length) return resolve(null);
    const tileW = 212;
    const tileH = 98;
    const gap = 12;
    const cols = Math.min(4, tiles.length);
    const gridRows = Math.ceil(tiles.length / cols);
    const titleH = (title ? 24 : 0) + (sub ? 18 : 0) + (title || sub ? 14 : 0);
    const totalW = cols * tileW + (cols - 1) * gap + pad * 2;
    const totalH = titleH + gridRows * tileH + (gridRows - 1) * gap + pad * 2;
    canvas.width = totalW * scale;
    canvas.height = totalH * scale;
    ctx.scale(scale, scale);
    ctx.fillStyle = surface;
    ctx.fillRect(0, 0, totalW, totalH);

    let y = pad;
    if (title) {
      ctx.fillStyle = ink;
      ctx.font = `600 16px ${font}`;
      ctx.fillText(title, pad, y + 15);
      y += 24;
    }
    if (sub) {
      ctx.fillStyle = muted;
      ctx.font = `400 12px ${font}`;
      ctx.fillText(sub, pad, y + 12);
      y += 18;
    }
    if (title || sub) y += 14;

    tiles.forEach((tile, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const tx = pad + col * (tileW + gap);
      const ty = y + row * (tileH + gap);
      ctx.fillStyle = bg;
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(tx, ty, tileW, tileH, 6);
      ctx.fill();
      ctx.stroke();

      const lbl = tile.querySelector(".av-kpi-label")?.textContent?.trim() || "";
      const val = tile.querySelector(".av-kpi-val")?.textContent?.trim() || "";
      const delta = tile.querySelector(".av-kpi-delta")?.textContent?.trim() || "";
      const ksub = tile.querySelector(".av-kpi-sub")?.textContent?.trim() || "";

      ctx.fillStyle = muted;
      ctx.font = `500 11.5px ${font}`;
      ctx.fillText(lbl.slice(0, 30), tx + 14, ty + 24);
      ctx.fillStyle = ink;
      ctx.font = `700 22px ${mono}`;
      ctx.fillText(val, tx + 14, ty + 55);
      const footText = [delta, ksub].filter(Boolean).join("  ");
      if (footText) {
        ctx.fillStyle = delta ? accent : muted;
        ctx.font = `${delta ? "600" : "400"} 11px ${delta ? mono : font}`;
        ctx.fillText(footText.slice(0, 30), tx + 14, ty + 78);
      }
    });
    canvas.toBlob((b) => resolve(b), "image/png");
  });
}

function renderCardToPngBlob(card: HTMLElement): Promise<Blob | null> {
  const ser = serializeStandaloneSvg(card);
  if (!ser) return renderTableOrKpiToPngBlob(card);

  return new Promise((resolve) => {
    const scale = 2;
    const pad = 28;
    const titleEl = card.querySelector<HTMLElement>(".av-title");
    const subEl = card.querySelector<HTMLElement>(".av-sub");
    const cs = getComputedStyle(card);
    const bg = cs.getPropertyValue("--av-surface").trim() || cs.getPropertyValue("--av-bg").trim() || "#fefdfa";
    const ink = cs.getPropertyValue("--av-ink").trim() || "#0e1113";
    const muted = cs.getPropertyValue("--av-muted").trim() || "#5f6368";
    const font = cs.getPropertyValue("--av-font").trim() || "sans-serif";

    const titleText = titleEl?.textContent?.trim() || "";
    const subText = subEl?.textContent?.trim() || "";
    const headH = (titleText ? 26 : 0) + (subText ? 20 : 0) + (titleText || subText ? 12 : 0);

    const canvas = document.createElement("canvas");
    canvas.width = (ser.width + pad * 2) * scale;
    canvas.height = (ser.height + headH + pad * 2) * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return resolve(null);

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
      canvas.toBlob((pngBlob) => resolve(pngBlob), "image/png");
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

function nativeBridge(): { postMessage: (msg: unknown) => void } | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { webkit?: { messageHandlers?: { antCanvas?: { postMessage: (msg: unknown) => void } } } };
  return w.webkit?.messageHandlers?.antCanvas ?? null;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const s = String(reader.result || "");
      const idx = s.indexOf(",");
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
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

/** Build a clean HTML table string from TSV for pasting directly into Excel / Sheets / Numbers. */
function tsvToHtmlTable(tsv: string): string {
  const rows = tsv.split("\n").map((line) => line.split("\t"));
  if (!rows.length) return "";
  const head = `<thead><tr>${rows[0].map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead>`;
  const body = `<tbody>${rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody>`;
  return `<table>${head}${body}</table>`;
}

const ICON_CHECK = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`;

function flashTrigger(btn: HTMLButtonElement | null, label: string): void {
  if (!btn) return;
  const span = btn.querySelector("span");
  if (span) {
    const prev = span.textContent;
    span.textContent = label;
    btn.classList.add("is-done");
    setTimeout(() => {
      span.textContent = prev;
      btn.classList.remove("is-done");
    }, 1400);
    return;
  }
  if (!btn.dataset.avOrigHtml) btn.dataset.avOrigHtml = btn.innerHTML;
  const prevTitle = btn.title;
  btn.innerHTML = ICON_CHECK;
  btn.title = label;
  btn.classList.add("is-done");
  setTimeout(() => {
    if (btn.dataset.avOrigHtml) btn.innerHTML = btn.dataset.avOrigHtml;
    btn.title = prevTitle;
    btn.classList.remove("is-done");
  }, 1400);
}

/** Hydrate a single rendered AntCanvas card element with all interactive behaviors. */
export function hydrateCard(card: HTMLElement): void {
  if (card.dataset.avHydrated === "1") return;
  card.dataset.avHydrated = "1";
  bindGlobalMenuClose();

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

  // 3. Swarm-style Copy & Save dropdown menu triggers
  card.querySelectorAll<HTMLButtonElement>("[data-av-menu-trigger]").forEach((trigger) => {
    trigger.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const menu = trigger.parentElement?.querySelector<HTMLElement>("[data-av-menu]");
      if (!menu) return;
      const willOpen = menu.hidden;
      closeAllMenus(willOpen ? menu : null);
      menu.hidden = !willOpen;
      trigger.setAttribute("aria-expanded", String(willOpen));
    });
  });

  // 4. Toolbar & menu actions
  card.querySelectorAll<HTMLButtonElement>("[data-av-action]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const action = btn.dataset.avAction;
      const slug = card.dataset.avSlug || "canvas";
      const parentTrigger = btn.closest(".av-menu-wrap")?.querySelector<HTMLButtonElement>("[data-av-menu-trigger]") || null;
      closeAllMenus();

      if (action === "svg") {
        const ser = serializeStandaloneSvg(card);
        if (ser) {
          const bridge = nativeBridge();
          if (bridge) {
            bridge.postMessage({ action: "saveText", text: ser.svgText, filename: `${slug}.svg`, mime: "image/svg+xml" });
          } else {
            triggerDownload(new Blob([ser.svgText], { type: "image/svg+xml;charset=utf-8" }), `${slug}.svg`);
          }
          flashTrigger(parentTrigger || btn, "Saved");
        }
      } else if (action === "png") {
        const blob = await renderCardToPngBlob(card);
        if (blob) {
          const bridge = nativeBridge();
          if (bridge) {
            const base64 = await blobToBase64(blob);
            bridge.postMessage({ action: "saveImage", base64, filename: `${slug}.png` });
          } else {
            triggerDownload(blob, `${slug}.png`);
          }
          flashTrigger(parentTrigger || btn, "Saved");
        }
      } else if (action === "copy-png") {
        const blob = await renderCardToPngBlob(card);
        if (!blob) return;
        const bridge = nativeBridge();
        if (bridge) {
          const base64 = await blobToBase64(blob);
          bridge.postMessage({ action: "copyImage", base64, slug });
          flashTrigger(parentTrigger || btn, "Copied");
          return;
        }
        try {
          if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
            await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
            flashTrigger(parentTrigger || btn, "Copied");
            return;
          }
        } catch {}
        triggerDownload(blob, `${slug}.png`);
        flashTrigger(parentTrigger || btn, "Saved");
      } else if (action === "copy-table") {
        const md = card.dataset.avMd || "";
        const tsv = card.dataset.avTsv || "";
        if (!md && !tsv) return;
        const bridge = nativeBridge();
        if (bridge) {
          bridge.postMessage({ action: "copyTable", markdown: md, tsv, slug });
          flashTrigger(parentTrigger || btn, "Copied");
          return;
        }
        try {
          if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write && tsv) {
            const htmlTbl = tsvToHtmlTable(tsv);
            await navigator.clipboard.write([
              new ClipboardItem({
                "text/plain": new Blob([md || tsv], { type: "text/plain" }),
                "text/html": new Blob([htmlTbl], { type: "text/html" }),
              }),
            ]);
          } else {
            await navigator.clipboard.writeText(md || tsv);
          }
          flashTrigger(parentTrigger || btn, "Copied");
        } catch {
          triggerDownload(new Blob([md || tsv], { type: "text/markdown;charset=utf-8" }), `${slug}.md`);
          flashTrigger(parentTrigger || btn, "Saved");
        }
      } else if (action === "csv") {
        const csv = card.dataset.avCsv || "";
        if (!csv) return;
        const bridge = nativeBridge();
        if (bridge) {
          bridge.postMessage({ action: "copyText", text: csv, slug });
          flashTrigger(parentTrigger || btn, "Copied");
          return;
        }
        try {
          await navigator.clipboard.writeText(csv);
          flashTrigger(parentTrigger || btn, "Copied");
        } catch {
          triggerDownload(new Blob([csv], { type: "text/csv;charset=utf-8" }), `${slug}.csv`);
          flashTrigger(parentTrigger || btn, "Saved");
        }
      } else if (action === "save-csv") {
        const csv = card.dataset.avCsv || "";
        if (!csv) return;
        const bridge = nativeBridge();
        if (bridge) {
          bridge.postMessage({ action: "saveText", text: csv, filename: `${slug}.csv`, mime: "text/csv" });
        } else {
          triggerDownload(new Blob([csv], { type: "text/csv;charset=utf-8" }), `${slug}.csv`);
        }
        flashTrigger(parentTrigger || btn, "Saved");
      } else if (action === "source") {
        const drawer = card.querySelector<HTMLElement>(".av-source");
        if (!drawer) return;
        drawer.hidden = !drawer.hidden;
        btn.setAttribute("aria-pressed", String(!drawer.hidden));
      }
    });
  });

  // 5. Interactive table sorting + instant filtering
  const table = card.querySelector<HTMLTableElement>("[data-av-table]");
  if (table) {
    const tbody = table.tBodies[0];
    const searchInput = card.querySelector<HTMLInputElement>("[data-av-table-search]");
    const clearBtn = card.querySelector<HTMLButtonElement>("[data-av-table-clear]");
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
      if (clearBtn) clearBtn.hidden = !q;
      if (countEl) {
        const rowWord = dataRows.length === 1 ? "row" : "rows";
        countEl.textContent = q ? `${shown} of ${dataRows.length}` : `${dataRows.length} ${rowWord}`;
      }
      if (emptyRow) emptyRow.hidden = shown > 0;
    };

    if (searchInput) {
      searchInput.addEventListener("input", applyFilter);
    }
    if (clearBtn && searchInput) {
      clearBtn.addEventListener("click", () => {
        searchInput.value = "";
        applyFilter();
        searchInput.focus();
      });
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
          sortDir = sortType === "num" ? -1 : 1;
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

  // Interactive flow node highlighting: hover/focus illuminates connected edges & neighbors
  const flowNodes = card.querySelectorAll<SVGGElement>("[data-av-flow-node]");
  if (flowNodes.length > 0) {
    const flowEdges = Array.from(card.querySelectorAll<SVGGElement>("[data-av-flow-edge]"));
    const setActive = (nodeId: string | null) => {
      if (!nodeId) {
        card.classList.remove("is-flow-hover");
        flowNodes.forEach((n) => n.classList.remove("is-related"));
        flowEdges.forEach((e) => e.classList.remove("is-related"));
        return;
      }
      const relatedNodes = new Set<string>([nodeId]);
      flowEdges.forEach((e) => {
        const hit = e.dataset.from === nodeId || e.dataset.to === nodeId;
        e.classList.toggle("is-related", hit);
        if (hit) {
          if (e.dataset.from) relatedNodes.add(e.dataset.from);
          if (e.dataset.to) relatedNodes.add(e.dataset.to);
        }
      });
      flowNodes.forEach((n) => n.classList.toggle("is-related", relatedNodes.has(n.dataset.avFlowNode || "")));
      card.classList.add("is-flow-hover");
    };
    flowNodes.forEach((n) => {
      const id = n.dataset.avFlowNode || "";
      n.addEventListener("pointerenter", () => setActive(id));
      n.addEventListener("pointerleave", () => setActive(null));
      n.addEventListener("focus", () => setActive(id));
      n.addEventListener("blur", () => setActive(null));
    });
  }
}

/** Hydrate every unhydrated AntCanvas card inside a container (or the whole document). */
export function hydrateAll(root: ParentNode = document): void {
  if (typeof document === "undefined") return;
  root.querySelectorAll<HTMLElement>("[data-av-root]").forEach(hydrateCard);
}

/**
 * Flicker-free streaming placeholder while an LLM is mid-generation on an unclosed ```canvas block.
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
