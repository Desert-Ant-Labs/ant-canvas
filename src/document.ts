/**
 * Standalone single-file offline HTML report compiler.
 *
 * Compiles Markdown + optional YAML frontmatter (including `theme:` overrides)
 * + fenced ```viz / ```chart blocks + standard Markdown tables & code into one
 * portable, zero-CDN HTML file with dark/light toggle, auto TOC, working
 * interactive charts/tables, and clean @media print PDF layout.
 */

import { esc, escAttr, slugify } from "./format.js";
import { resolveTheme, themeFontFaceCSS, themeToCssVars } from "./theme.js";
import type { ChartPaletteName, DocumentOptions, RenderOptions, ThemeInput, ThemePresetName } from "./types.js";

export interface FrontmatterResult {
  meta: {
    title?: string;
    subtitle?: string;
    description?: string;
    author?: string;
    date?: string;
    image?: string;
    toc?: string;
    theme?: ThemeInput;
  };
  body: string;
}

/** Lightweight YAML frontmatter parser supporting nested `theme:` overrides. */
export function parseDocumentFrontmatter(markdown: string): FrontmatterResult {
  const norm = String(markdown || "").replace(/\r\n?/g, "\n");
  const lines = norm.split("\n");
  if (lines.length < 3 || lines[0].trim() !== "---") {
    return { meta: {}, body: norm };
  }
  let end = -1;
  for (let i = 1; i < Math.min(lines.length, 80); i++) {
    if (lines[i].trim() === "---") {
      end = i;
      break;
    }
  }
  if (end < 0) return { meta: {}, body: norm };

  const meta: FrontmatterResult["meta"] = {};
  const theme: ThemeInput = {};
  let inTheme = false;
  let hasTheme = false;

  const stripQ = (s: string) => s.trim().replace(/^["']|["']$/g, "");

  for (let i = 1; i < end; i++) {
    const raw = lines[i];
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    const isIndented = /^\s+/.test(raw);
    const kv = raw.trim().match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const k = kv[1].toLowerCase();
    const v = stripQ(kv[2]);

    if (!isIndented) {
      inTheme = k === "theme" && !v;
      if (k === "title") meta.title = v;
      else if (k === "subtitle" || k === "sub") meta.subtitle = v;
      else if (k === "description" || k === "desc") meta.description = v;
      else if (k === "author") meta.author = v;
      else if (k === "date") meta.date = v;
      else if (k === "image" || k === "og_image" || k === "og-image") meta.image = v;
      else if (k === "toc") meta.toc = v;
      else if (k === "theme" && v) {
        theme.preset = v as ThemePresetName;
        hasTheme = true;
      } else if (k === "accent" && v) {
        theme.accent = v;
        hasTheme = true;
      } else if (k === "palette" && v) {
        theme.palette = v.toLowerCase() as ChartPaletteName;
        hasTheme = true;
      }
    } else if (inTheme) {
      hasTheme = true;
      if (k === "preset") theme.preset = v as ThemePresetName;
      else if (k === "palette") theme.palette = v.toLowerCase() as ChartPaletteName;
      else if (k === "font") theme.font = v;
      else if (k === "mono") theme.mono = v;
      else if (k === "bg") theme.bg = v;
      else if (k === "surface") theme.surface = v;
      else if (k === "border") theme.border = v;
      else if (k === "ink") theme.ink = v;
      else if (k === "muted") theme.muted = v;
      else if (k === "accent") theme.accent = v;
      else if (k === "primary") theme.primary = v;
      else if (k === "secondary") theme.secondary = v;
      else if (k === "tertiary") theme.tertiary = v;
      else if (k === "footer" || k === "brand") theme.footer = v;
      else if (k === "radius") {
        const rn = Number.parseFloat(v);
        if (Number.isFinite(rn)) theme.radius = rn;
      } else if (k === "others") {
        const clean = v.replace(/^\[|\]$/g, "");
        theme.others = clean.split(",").map(stripQ).filter(Boolean);
      } else if (k === "series") {
        const clean = v.replace(/^\[|\]$/g, "");
        theme.series = clean.split(",").map(stripQ).filter(Boolean);
      }
    }
  }

  if (hasTheme) meta.theme = theme;
  return { meta, body: lines.slice(end + 1).join("\n").trimStart() };
}

function safeHref(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (s.startsWith("#")) return s;
  if (/^(https?:|mailto:)/i.test(s)) return s;
  return null;
}

function renderInline(text: string): string {
  // Process code spans first so inline code isn't formatted as bold/italic
  const parts = String(text || "").split(/(`[^`]+`)/g);
  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) {
        return `<code>${esc(part.slice(1, -1))}</code>`;
      }
      let out = esc(part);
      // Markdown links [label](url)
      out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, url: string) => {
        const href = safeHref(url);
        if (!href) return label;
        const ext = href.startsWith("#") ? "" : ` target="_blank" rel="noopener noreferrer"`;
        return `<a href="${escAttr(href)}"${ext}>${label}</a>`;
      });
      out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
      return out;
    })
    .join("");
}

export function compileDocumentHtml(
  markdown: string,
  renderVizFn: (source: string, opts?: RenderOptions) => string,
  opts: DocumentOptions = {}
): string {
  const { meta, body } = parseDocumentFrontmatter(markdown);
  const cascade = [...(opts.themeCascade || []), opts.theme, meta.theme];
  const theme = resolveTheme(cascade, false);
  const lightTheme = theme.isDark ? resolveTheme([...cascade, { preset: "paper" }], false) : theme;
  const darkTheme = theme.isDark ? theme : resolveTheme([...cascade, { preset: "dark" }], true);

  const lines = body.split("\n");
  const blocks: string[] = [];
  const headings: Array<{ id: string; text: string }> = [];
  let docTitle = opts.title || meta.title || "";
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced blocks (```viz, ```chart, or regular code)
    const fence = line.match(/^ {0,3}(`{3,}|~{3,})\s*([a-zA-Z0-9_+#.-]*)\s*$/);
    if (fence) {
      const ch = fence[1][0];
      const len = fence[1].length;
      const lang = (fence[2] || "").toLowerCase();
      const closeRe = new RegExp(`^\\s{0,3}${ch === "`" ? "`" : "~"}{${len},}\\s*$`);
      const buf: string[] = [];
      i++;
      while (i < lines.length && !closeRe.test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const raw = buf.join("\n");
      if (lang === "canvas" || lang === "viz" || lang === "chart") {
        blocks.push(renderVizFn(raw, { themeCascade: cascade, includeSource: true, showThemeFooter: false, inheritTheme: true }));
      } else {
        blocks.push(
          `<div class="av-doc-code">` +
            (lang ? `<div class="av-doc-code-lang">${esc(lang)}</div>` : "") +
            `<pre><code>${esc(raw)}</code></pre>` +
          `</div>`
        );
      }
      continue;
    }

    // Headings
    const hm = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hm) {
      const level = hm[1].length;
      const text = hm[2].trim();
      if (level === 1) {
        if (!docTitle) {
          docTitle = text;
          i++;
          continue;
        }
        const normH1 = text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        const normDoc = docTitle.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        const h1Words = new Set(normH1.split(" ").filter((w) => w.length > 2));
        const docWords = new Set(normDoc.split(" ").filter((w) => w.length > 2));
        let overlap = 0;
        for (const w of h1Words) if (docWords.has(w)) overlap++;
        const ratio = h1Words.size > 0 ? overlap / h1Words.size : 0;
        if (normH1 === normDoc || normDoc.startsWith(normH1) || normH1.startsWith(normDoc) || (blocks.length === 0 && ratio >= 0.6)) {
          i++;
          continue;
        }
      }
      const id = slugify(text);
      if (level === 2) headings.push({ id, text });
      blocks.push(`<h${level} id="${escAttr(id)}">${renderInline(text)}</h${level}>`);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(`<hr class="av-doc-hr">`);
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(`<blockquote class="av-doc-quote">${qLines.map(renderInline).join("<br>")}</blockquote>`);
      continue;
    }

    // Standard Markdown pipe table -> render through AntViz interactive table!
    if (trimmed.startsWith("|") && i + 1 < lines.length && /^\|?\s*:?-{2,}:?\s*\|/.test(lines[i + 1].trim())) {
      const tLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        tLines.push(lines[i]);
        i++;
      }
      blocks.push(renderVizFn(`type: table\n${tLines.join("\n")}`, { themeCascade: cascade, includeSource: false, showThemeFooter: false, inheritTheme: true }));
      continue;
    }

    // Lists
    if (/^[-*+]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      const ordered = /^\d+\.\s+/.test(trimmed);
      const items: string[] = [];
      while (i < lines.length && (ordered ? /^\d+\.\s+/.test(lines[i].trim()) : /^[-*+]\s+/.test(lines[i].trim()))) {
        items.push(lines[i].trim().replace(ordered ? /^\d+\.\s+/ : /^[-*+]\s+/, ""));
        i++;
      }
      const tag = ordered ? "ol" : "ul";
      blocks.push(`<${tag} class="av-doc-list">${items.map((x) => `<li>${renderInline(x)}</li>`).join("")}</${tag}>`);
      continue;
    }

    // Paragraph
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^ {0,3}(`{3,}|~{3,})/.test(lines[i]) &&
      !/^#{1,4}\s+/.test(lines[i].trim()) &&
      !/^>\s?/.test(lines[i].trim()) &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith("|")
    ) {
      pLines.push(lines[i].trim());
      i++;
    }
    blocks.push(`<p class="av-doc-p">${renderInline(pLines.join(" "))}</p>`);
  }

  const finalTitle = docTitle || "Report";
  const subtitle = opts.subtitle || meta.subtitle || "";
  const description = meta.description || subtitle || finalTitle;
  const author = opts.author || meta.author || "";
  const date = opts.date || meta.date || "";
  const ogImage = meta.image ? safeHref(meta.image) : null;
  const metaParts = [author, date].filter(Boolean);

  const tocPref = meta.toc?.toLowerCase();
  const showToc =
    opts.toc === true ||
    (opts.toc !== false && tocPref !== "false" && (tocPref === "true" || headings.length >= 6));
  const tocHtml = showToc
    ? `<nav class="av-doc-toc" aria-label="Contents">` +
        headings.map((h) => `<a href="#${escAttr(h.id)}">${esc(h.text)}</a>`).join("") +
      `</nav>`
    : "";

  const initialTheme = theme.isDark ? "dark" : "light";
  const docSlug = slugify(finalTitle) || "report";
  const dotsIcon = `<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.2" cy="8" r="1.25"/><circle cx="8" cy="8" r="1.25"/><circle cx="12.8" cy="8" r="1.25"/></svg>`;
  const sunIcon = `<svg class="av-icon-sun" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1"/></svg>`;
  const moonIcon = `<svg class="av-icon-moon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.2 10.1A5.5 5.5 0 0 1 5.9 2.8a5.5 5.5 0 1 0 7.3 7.3Z"/></svg>`;
  const pdfIcon = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2.5h5.2L12.5 5.8V13.5a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1Z"/><path d="M9 2.5v3.5h3.5"/><path d="M5.5 9.5h5M5.5 11.8h3.2"/></svg>`;
  const downloadIcon = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5v7.5M5.2 7.5 8 10.3l2.8-2.8M2.5 12.2v1a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1"/></svg>`;

  const themeMenuItem =
    opts.themeToggle !== false
      ? `<button class="av-menu-item av-doc-menu-item" id="av-theme-toggle" type="button" role="menuitem">${sunIcon}${moonIcon}<span data-av-theme-label>${initialTheme === "dark" ? "Light mode" : "Dark mode"}</span></button>` +
        `<div class="av-menu-sep" role="separator"></div>`
      : "";
  const docActionsHtml =
    `<div class="av-menu-wrap">` +
      `<button class="av-icon-btn av-doc-menu-btn" id="av-doc-menu-btn" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Document actions" title="Document actions">${dotsIcon}</button>` +
      `<div class="av-menu av-doc-menu" id="av-doc-menu" role="menu" hidden>` +
        themeMenuItem +
        `<button class="av-menu-item av-doc-menu-item" id="av-pdf-btn" type="button" role="menuitem">${pdfIcon}<span>Export PDF</span></button>` +
        `<button class="av-menu-item av-doc-menu-item" id="av-html-btn" type="button" role="menuitem">${downloadIcon}<span>Save HTML</span></button>` +
      `</div>` +
    `</div>`;

  const lightVars = themeToCssVars(lightTheme);
  const darkVars = themeToCssVars(darkTheme);
  const fontFace = themeFontFaceCSS(theme);

  const closeScript = `${String.fromCharCode(60)}/script>`;
  const inlineCss = opts.cssText || "";
  const inlineJs = opts.standalone !== false && opts.runtimeJs
    ? `<script>\n${opts.runtimeJs.replace(/<\/script>/gi, "<\\/script>")}\n${closeScript}`
    : "";

  const bootScript = `<script>
(function(){
  var html = document.documentElement;
  if (window.AntCanvas && window.AntCanvas.hydrateAll) window.AntCanvas.hydrateAll(document);
  var menuBtn = document.getElementById("av-doc-menu-btn");
  var menu = document.getElementById("av-doc-menu");
  var tBtn = document.getElementById("av-theme-toggle");
  var pBtn = document.getElementById("av-pdf-btn");
  var hBtn = document.getElementById("av-html-btn");
  var themeMeta = document.querySelector('meta[name="theme-color"]');
  var lightBg = ${JSON.stringify(lightTheme.bg)};
  var darkBg = ${JSON.stringify(darkTheme.bg)};
  var docSlug = ${JSON.stringify(docSlug)};
  var nativeBridge = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.antCanvas;

  function closeMenu() {
    if (!menu || !menuBtn) return;
    menu.hidden = true;
    menuBtn.setAttribute("aria-expanded", "false");
  }
  if (menuBtn && menu) {
    menuBtn.addEventListener("click", function(e) {
      e.stopPropagation();
      var open = menu.hidden;
      menu.hidden = !open;
      menuBtn.setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("click", function(e) {
      if (!menu.hidden && !menu.contains(e.target) && e.target !== menuBtn) closeMenu();
    });
    document.addEventListener("keydown", function(e) {
      if (e.key === "Escape") closeMenu();
    });
  }
  if (tBtn) {
    tBtn.addEventListener("click", function() {
      var next = html.dataset.avTheme === "dark" ? "light" : "dark";
      html.dataset.avTheme = next;
      var lblEl = tBtn.querySelector("[data-av-theme-label]");
      if (lblEl) lblEl.textContent = next === "dark" ? "Light mode" : "Dark mode";
      if (themeMeta) themeMeta.setAttribute("content", next === "dark" ? darkBg : lightBg);
      document.querySelectorAll("[data-av-root]").forEach(function(el) { el.dataset.avTheme = next; });
      closeMenu();
    });
  }
  if (pBtn) {
    pBtn.addEventListener("click", function() {
      closeMenu();
      requestAnimationFrame(function() {
        if (nativeBridge) {
          nativeBridge.postMessage({ action: "exportPdf", filename: docSlug + ".pdf" });
        } else {
          window.print();
        }
      });
    });
  }
  if (hBtn) {
    hBtn.addEventListener("click", function() {
      closeMenu();
      var raw = "<!doctype html>\\n" + html.outerHTML;
      if (nativeBridge) {
        nativeBridge.postMessage({ action: "saveText", text: raw, filename: docSlug + ".html", mime: "text/html" });
        return;
      }
      var blob = new Blob([raw], { type: "text/html;charset=utf-8" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = docSlug + ".html";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function() { URL.revokeObjectURL(url); }, 1000);
    });
  }
})();
${closeScript}`;

  const ogTags = [
    `<meta name="description" content="${escAttr(description)}">`,
    author ? `<meta name="author" content="${escAttr(author)}">` : "",
    `<meta name="theme-color" content="${escAttr(theme.bg)}">`,
    `<meta property="og:type" content="article">`,
    `<meta property="og:title" content="${escAttr(finalTitle)}">`,
    `<meta property="og:description" content="${escAttr(description)}">`,
    ogImage ? `<meta property="og:image" content="${escAttr(ogImage)}">` : "",
    `<meta name="twitter:card" content="${ogImage ? "summary_large_image" : "summary"}">`,
    `<meta name="twitter:title" content="${escAttr(finalTitle)}">`,
    `<meta name="twitter:description" content="${escAttr(description)}">`,
    ogImage ? `<meta name="twitter:image" content="${escAttr(ogImage)}">` : "",
  ].filter(Boolean).join("\n");

  return `<!doctype html>
<html lang="en" data-av-theme="${initialTheme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(finalTitle)}</title>
${ogTags}
<style>
${fontFace}
:root, html[data-av-theme="light"] { ${lightVars}; }
html[data-av-theme="dark"] { ${darkVars}; }
${inlineCss}
</style>
</head>
<body class="av-doc-body">
  <div class="av-doc-shell">
    <header class="av-doc-header">
      <div class="av-doc-top-row">
        <h1 class="av-doc-title">${esc(finalTitle)}</h1>
        <div class="av-doc-actions">${docActionsHtml}</div>
      </div>
      ${subtitle ? `<p class="av-doc-subtitle">${esc(subtitle)}</p>` : ""}
      ${metaParts.length ? `<div class="av-doc-meta">${metaParts.map((m) => `<span>${esc(m)}</span>`).join('<span class="av-dot-sep">·</span>')}</div>` : ""}
    </header>
    ${tocHtml}
    <main class="av-doc-main">
      ${blocks.join("\n")}
    </main>
    ${theme.footer ? `<footer class="av-doc-footer">${esc(theme.footer)}</footer>` : ""}
  </div>
  ${inlineJs}
  ${bootScript}
</body>
</html>`;
}
