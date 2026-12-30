import { esc } from "../format.js";
import type { RenderOptions, ResolvedTheme, VizSpec } from "../types.js";
import { wrapCard } from "./chrome.js";

function renderCalloutInline(text: string): string {
  return esc(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

function renderCalloutLines(text: string): string {
  const paragraphs = String(text || "")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  return paragraphs
    .map((p) => {
      const lines = p.split("\n").map((l) => l.trim()).filter(Boolean);
      if (lines.every((l) => /^[-*]\s+/.test(l))) {
        return `<ul class="av-callout-list">${lines.map((l) => `<li>${renderCalloutInline(l.replace(/^[-*]\s+/, ""))}</li>`).join("")}</ul>`;
      }
      return `<p class="av-callout-p">${lines.map(renderCalloutInline).join("<br>")}</p>`;
    })
    .join("");
}

export function renderCallout(spec: VizSpec, theme: ResolvedTheme, opts?: RenderOptions): string {
  const bodyHtml =
    `<div class="av-callout is-${spec.tone}">` +
      (spec.title ? `<div class="av-callout-title">${esc(spec.title)}</div>` : "") +
      (spec.bodyText ? `<div class="av-callout-body">${renderCalloutLines(spec.bodyText)}</div>` : "") +
    `</div>`;

  // Render title inside the callout accent strip rather than duplicated in card header
  const strippedSpec: VizSpec = { ...spec, title: "", subtitle: "" };
  return wrapCard({ spec: strippedSpec, theme, bodyHtml, renderOptions: { ...opts, toolbar: false, includeSource: false }, hasSvg: false });
}
