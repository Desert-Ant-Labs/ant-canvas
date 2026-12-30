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
import type { DocumentOptions, RenderOptions, ThemeInput, ThemePresetName } from "./types.js";

export interface FrontmatterResult {
  meta: {
    title?: string;
    subtitle?: string;
    description?: string;
    author?: string;
    date?: string;
    image?: string;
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
      else if (k === "theme" && v) {
        theme.preset = v as ThemePresetName;
        hasTheme = true;
      } else if (k === "accent" && v) {
        theme.accent = v;
        hasTheme = true;
      }
    } else if (inTheme) {
      hasTheme = true;
      if (k === "preset") theme.preset = v as ThemePresetName;
      else if (k === "font") theme.font = v;
      else if (k === "mono") theme.mono = v;
      else if (k === "bg") theme.bg = v;
      else if (k === "surface") theme.surface = v;
      else if (k === "border") theme.border = v;
      else if (k === "ink") theme.ink = v;
      else if (k === "muted") theme.muted = v;
      else if (k === "accent") theme.accent = v;
      else if (k === "footer" || k === "brand") theme.footer = v;
      else if (k === "radius") {
        const rn = Number.parseFloat(v);
        if (Number.isFinite(rn)) theme.radius = rn;
      } else if (k === "series" || k === "palette") {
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
      if (level === 1 && !docTitle) {
        docTitle = text;
        i++;
        continue;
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

  const showToc = opts.toc !== false && headings.length >= 3;
  const tocHtml = showToc
    ? `<nav class="av-doc-toc" aria-label="Contents">` +
        `<span class="av-doc-toc-label">Contents</span>` +
        headings.map((h) => `<a href="#${escAttr(h.id)}">${esc(h.text)}</a>`).join("") +
      `</nav>`
    : "";

  const initialTheme = theme.isDark ? "dark" : "light";
  const toggleBtn =
    opts.themeToggle !== false
      ? `<button class="av-doc-btn" id="av-theme-toggle" type="button" title="Switch light or dark theme">${initialTheme === "dark" ? "Light" : "Dark"}</button>`
      : "";
  const printBtn = `<button class="av-doc-btn" id="av-print-btn" type="button" title="Print or save PDF">Print / PDF</button>`;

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
  var tBtn = document.getElementById("av-theme-toggle");
  if (tBtn) {
    tBtn.addEventListener("click", function() {
      var next = html.dataset.avTheme === "dark" ? "light" : "dark";
      html.dataset.avTheme = next;
      tBtn.textContent = next === "dark" ? "Light" : "Dark";
      document.querySelectorAll("[data-av-root]").forEach(function(el) { el.dataset.avTheme = next; });
    });
  }
  var pBtn = document.getElementById("av-print-btn");
  if (pBtn) pBtn.addEventListener("click", function() { window.print(); });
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
        <div class="av-doc-actions">${toggleBtn}${printBtn}</div>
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
