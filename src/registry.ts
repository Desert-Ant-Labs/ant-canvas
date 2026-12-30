import type { RenderOptions, ResolvedTheme, VizSpec } from "./types.js";

export type RendererFn = (
  spec: VizSpec,
  theme: ResolvedTheme,
  opts?: RenderOptions,
  renderChild?: (spec: VizSpec, opts?: RenderOptions) => string
) => string;

const registry = new Map<string, RendererFn>();

/** Register a visual renderer by canonical type name (enables clean plugin/custom visuals). */
export function registerRenderer(type: string, fn: RendererFn): void {
  const key = String(type || "").trim().toLowerCase();
  if (key) registry.set(key, fn);
}

/** Look up a registered renderer by type name. */
export function getRenderer(type: string): RendererFn | undefined {
  return registry.get(String(type || "").trim().toLowerCase());
}

/** List all currently registered visual renderer types. */
export function listRenderers(): string[] {
  return Array.from(registry.keys());
}
