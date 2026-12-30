import type { RenderOptions, ResolvedTheme, VizSpec } from "../types.js";
import { wrapCard } from "./chrome.js";

export function renderGrid(
  spec: VizSpec,
  theme: ResolvedTheme,
  renderChild: (child: VizSpec, opts?: RenderOptions) => string,
  opts?: RenderOptions
): string {
  const children = spec.children || [];
  const cols = Math.max(1, Math.min(4, spec.columns || 2));
  const panels = children
    .map((child) => {
      const fullSpan = child.type === "kpi" || child.type === "table" || child.type === "callout";
      const html = renderChild(child, {
        ...opts,
        compact: cols >= 2 && !fullSpan,
        themeCascade: [...(opts?.themeCascade || []), opts?.theme, spec.theme],
      });
      return `<div class="av-grid-cell${fullSpan ? " is-span-all" : ""}">${html}</div>`;
    })
    .join("");

  const bodyHtml = `<div class="av-dash-grid" style="--av-grid-cols:${cols}">${panels}</div>`;
  return wrapCard({
    spec,
    theme,
    bodyHtml,
    renderOptions: { ...opts, toolbar: false, includeSource: false },
    hasSvg: false,
  });
}
