import { esc, escAttr, humanizeLabel } from "../format.js";
import type { RenderOptions, ResolvedTheme, VizSpec } from "../types.js";
import { nextId, wrapCard } from "./chrome.js";

export type FlowNodeShape = "box" | "pill" | "circle" | "diamond" | "db";
export type FlowNodeTone =
  | "default"
  | "accent"
  | "secondary"
  | "tertiary"
  | "positive"
  | "warning"
  | "negative"
  | "muted";
export type FlowEdgeStyle = "solid" | "dashed" | "bi";

export interface FlowNode {
  id: string;
  label: string;
  sub: string;
  shape: FlowNodeShape;
  tone: FlowNodeTone;
  group?: string;
}

export interface FlowEdge {
  from: string;
  to: string;
  label: string;
  style: FlowEdgeStyle;
}

export interface FlowGroup {
  id: string;
  title: string;
  nodeIds: string[];
}

export interface FlowGraph {
  direction: "lr" | "tb";
  nodes: FlowNode[];
  edges: FlowEdge[];
  groups: FlowGroup[];
}

const TONE_ALIASES: Record<string, FlowNodeTone> = {
  accent: "accent",
  primary: "accent",
  s1: "accent",
  teal: "accent",
  secondary: "secondary",
  s2: "secondary",
  tertiary: "tertiary",
  s3: "tertiary",
  positive: "positive",
  ok: "positive",
  success: "positive",
  green: "positive",
  warning: "warning",
  warn: "warning",
  amber: "warning",
  negative: "negative",
  error: "negative",
  danger: "negative",
  red: "negative",
  muted: "muted",
  subtle: "muted",
  gray: "muted",
  other: "muted",
};

function parseNodeToken(raw: string): {
  id: string;
  label?: string;
  sub?: string;
  shape?: FlowNodeShape;
  tone?: FlowNodeTone;
} | null {
  const token = raw.trim().replace(/;+$/, "").trim();
  if (!token) return null;

  let id = "";
  let inner = "";
  let extraSub = "";
  let shape: FlowNodeShape | undefined;

  // Tolerate small-model combo like `((VoiceNote)) [Input]`
  const circSubM = token.match(/^\(\(([\s\S]+?)\)\)\s*\[([\s\S]+)\]$/);
  // Match shapes in order of longest delimiter first: [(...)], ((...)), [...], (...), {...}
  // Leading ID is optional so both `API[Gateway | accent]` and `[Gateway | accent]` work cleanly.
  const dbM = !circSubM ? token.match(/^([A-Za-z0-9_.-]*)\s*\[\(([\s\S]+)\)\]$/) : null;
  const circM = !circSubM && !dbM ? token.match(/^([A-Za-z0-9_.-]*)\s*\(\(([\s\S]+)\)\)$/) : null;
  const boxM = !circSubM && !dbM && !circM ? token.match(/^([A-Za-z0-9_.-]*)\s*\[([\s\S]+)\]$/) : null;
  const pillM = !circSubM && !dbM && !circM && !boxM ? token.match(/^([A-Za-z0-9_.-]*)\s*\(([\s\S]+)\)$/) : null;
  const diamM = !circSubM && !dbM && !circM && !boxM && !pillM ? token.match(/^([A-Za-z0-9_.-]*)\s*\{([\s\S]+)\}$/) : null;

  if (circSubM) {
    inner = circSubM[1];
    extraSub = circSubM[2].trim();
    shape = "circle";
  } else if (dbM) {
    id = dbM[1];
    inner = dbM[2];
    shape = "db";
  } else if (circM) {
    id = circM[1];
    inner = circM[2];
    shape = "circle";
  } else if (boxM) {
    id = boxM[1];
    inner = boxM[2];
    shape = "box";
  } else if (pillM) {
    id = pillM[1];
    inner = pillM[2];
    shape = "pill";
  } else if (diamM) {
    id = diamM[1];
    inner = diamM[2];
    shape = "diamond";
  } else if (/^[A-Za-z0-9_.-]+$/.test(token)) {
    return { id: token };
  } else {
    // Quoted or freeform bare label like "Web Browser" or non-Latin labels
    const clean = token.replace(/^["']|["']$/g, "").trim();
    if (!clean) return null;
    const slug = clean.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "");
    return { id: slug || `label:${clean}`, label: clean, shape: "box" };
  }

  let body = inner.trim().replace(/^["']|["']$/g, "").trim();
  let tone: FlowNodeTone | undefined;
  const pipeIdx = body.lastIndexOf("|");
  if (pipeIdx > 0) {
    const maybeTone = body.slice(pipeIdx + 1).trim().toLowerCase();
    if (TONE_ALIASES[maybeTone]) {
      tone = TONE_ALIASES[maybeTone];
      body = body.slice(0, pipeIdx).trim();
    }
  }

  let label = body;
  let sub = extraSub;
  const semiIdx = body.indexOf("; ");
  if (semiIdx > 0) {
    label = body.slice(0, semiIdx).trim();
    sub = sub ? `${body.slice(semiIdx + 2).trim()} · ${sub}` : body.slice(semiIdx + 2).trim();
  }

  if (!id) {
    const slug = label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "");
    id = slug || `node:${label}`;
  }

  return { id, label: label || humanizeLabel(id), sub, shape, tone };
}

/**
 * Parse a compact declarative flow/architecture diagram body into a FlowGraph.
 * Accepts chained arrows (`A -> B -> C`), Mermaid-style edge labels (`-->|HTTP|`),
 * colon edge labels (`A -> B: HTTP`), and `group Name { ... }` or `subgraph Name ... end`.
 */
export function parseFlowGraph(bodyLines: string[], defaultDir: "lr" | "tb" = "lr"): FlowGraph {
  let direction: "lr" | "tb" = defaultDir;
  const nodeMap = new Map<string, FlowNode>();
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const groups: FlowGroup[] = [];
  const groupStack: FlowGroup[] = [];
  const explicitLabelIds = new Set<string>();

  const upsertNode = (tok: ReturnType<typeof parseNodeToken>): FlowNode | null => {
    if (!tok) return null;
    let resolvedId = tok.id;
    let existing = nodeMap.get(resolvedId);
    // If a small model reuses a category prefix with a different explicit label
    // (e.g. `Service[Transcribe] -> Service[Redact]`), disambiguate instead of
    // overwriting the first node into a self-loop.
    if (
      existing &&
      tok.label &&
      explicitLabelIds.has(resolvedId) &&
      existing.label.toLowerCase() !== tok.label.toLowerCase()
    ) {
      const labelSlug = tok.label
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "_")
        .replace(/^_|_$/g, "");
      resolvedId = `${tok.id}__${labelSlug || nodes.length + 1}`;
      existing = nodeMap.get(resolvedId);
    }
    if (!existing) {
      existing = {
        id: resolvedId,
        label: tok.label || humanizeLabel(resolvedId),
        sub: tok.sub || "",
        shape: tok.shape || "box",
        tone: tok.tone || "default",
        group: groupStack[groupStack.length - 1]?.id,
      };
      nodeMap.set(resolvedId, existing);
      nodes.push(existing);
    } else {
      if (tok.label) existing.label = tok.label;
      if (tok.sub) existing.sub = tok.sub;
      if (tok.shape) existing.shape = tok.shape;
      if (tok.tone) existing.tone = tok.tone;
      if (!existing.group && groupStack.length > 0) {
        existing.group = groupStack[groupStack.length - 1].id;
      }
    }
    if (tok.label) explicitLabelIds.add(existing.id);
    const activeGroup = groupStack[groupStack.length - 1];
    if (activeGroup && !activeGroup.nodeIds.includes(existing.id)) {
      activeGroup.nodeIds.push(existing.id);
    }
    return existing;
  };

  const arrowPattern = /(<->|-\.->|\.\.>|-->|->|=>)(?:\s*\|([^|]*)\|)?/g;

  for (const rawLine of bodyLines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("//") || trimmed.startsWith("%%")) continue;

    // Tolerate Mermaid header lines (`graph LR`, `flowchart TD`)
    const mermaidDir = trimmed.match(/^(?:graph|flowchart)\s+(LR|RL|TB|TD)\s*;?$/i);
    if (mermaidDir) {
      direction = /^T/i.test(mermaidDir[1]) ? "tb" : "lr";
      continue;
    }

    // Group opener: `group Backend {` or `subgraph Backend`
    const groupOpen = trimmed.match(/^(?:group|subgraph)\s+(.+?)\s*\{?\s*$/i);
    if (groupOpen && (trimmed.endsWith("{") || /^subgraph\b/i.test(trimmed))) {
      let title = groupOpen[1].replace(/\{$/, "").trim().replace(/^["']|["']$/g, "");
      const bracketTitle = title.match(/^[A-Za-z0-9_-]+\s*\[(.+)\]$/);
      if (bracketTitle) title = bracketTitle[1].trim();
      const grp: FlowGroup = { id: `g${groups.length + 1}`, title: title || `Group ${groups.length + 1}`, nodeIds: [] };
      groups.push(grp);
      groupStack.push(grp);
      continue;
    }

    // Group closer: `}` or `end`
    if (trimmed === "}" || trimmed.toLowerCase() === "end") {
      if (groupStack.length > 0) groupStack.pop();
      continue;
    }

    // Split along arrows FIRST (respecting brackets and quotes), then extract any
    // optional top-level `: edge label` suffix on each non-initial segment so chained
    // statements like `User((User)) -> API[Gateway]: HTTPS -> DB[(Store)]` keep every node!
    const lineBody = trimmed.replace(/;+$/, "").trim();
    arrowPattern.lastIndex = 0;
    const segments: string[] = [];
    const connectors: Array<{ style: FlowEdgeStyle; label: string }> = [];
    let lastIdx = 0;
    let m: RegExpExecArray | null;
    while ((m = arrowPattern.exec(lineBody)) !== null) {
      // Check bracket/quote depth before match so `->` inside labels doesn't split
      let d = 0;
      let inQuote: string | null = null;
      for (let i = 0; i < m.index; i++) {
        const ch = lineBody[i];
        if (inQuote) {
          if (ch === inQuote) inQuote = null;
          continue;
        }
        if (ch === '"' || ch === "'") { inQuote = ch; continue; }
        if (ch === "[" || ch === "(" || ch === "{") d++;
        else if (ch === "]" || ch === ")" || ch === "}") d = Math.max(0, d - 1);
      }
      if (d !== 0 || inQuote) continue;
      segments.push(lineBody.slice(lastIdx, m.index).trim());
      const rawArrow = m[1];
      const style: FlowEdgeStyle =
        rawArrow === "<->" ? "bi" : rawArrow === "-.->" || rawArrow === "..>" || rawArrow === "-->" ? "dashed" : "solid";
      connectors.push({ style, label: (m[2] || "").trim() });
      lastIdx = m.index + m[0].length;
    }
    segments.push(lineBody.slice(lastIdx).trim());

    if (connectors.length === 0) {
      upsertNode(parseNodeToken(lineBody));
      continue;
    }

    const extractColonSuffix = (seg: string): { nodePart: string; suffix: string } => {
      let d = 0;
      let inQuote: string | null = null;
      for (let i = 0; i < seg.length; i++) {
        const ch = seg[i];
        if (inQuote) {
          if (ch === inQuote) inQuote = null;
          continue;
        }
        if (ch === '"' || ch === "'") { inQuote = ch; continue; }
        if (ch === "[" || ch === "(" || ch === "{") d++;
        else if (ch === "]" || ch === ")" || ch === "}") d = Math.max(0, d - 1);
        else if (ch === ":" && d === 0) {
          return { nodePart: seg.slice(0, i).trim(), suffix: seg.slice(i + 1).trim() };
        }
      }
      return { nodePart: seg, suffix: "" };
    };

    const parsedNodes: Array<FlowNode | null> = [];
    const segSuffixes: string[] = [];
    for (let i = 0; i < segments.length; i++) {
      if (i === 0) {
        parsedNodes.push(upsertNode(parseNodeToken(segments[i])));
        segSuffixes.push("");
      } else {
        const { nodePart, suffix } = extractColonSuffix(segments[i]);
        parsedNodes.push(upsertNode(parseNodeToken(nodePart)));
        segSuffixes.push(suffix);
      }
    }

    for (let i = 0; i < connectors.length; i++) {
      const from = parsedNodes[i];
      const to = parsedNodes[i + 1];
      if (!from || !to) continue;
      const edgeLabel = connectors[i].label || segSuffixes[i + 1] || "";
      edges.push({ from: from.id, to: to.id, label: edgeLabel, style: connectors[i].style });
    }
  }

  return {
    direction,
    nodes,
    edges,
    groups: groups.filter((g) => g.nodeIds.length > 0),
  };
}

function wrapText(text: string, maxChars: number, maxLines = 3): string[] {
  const clean = text.trim();
  if (!clean) return [""];
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= maxChars) {
      cur = next;
    } else {
      if (cur) lines.push(cur);
      cur = w.length > maxChars ? `${w.slice(0, maxChars - 1)}…` : w;
      if (lines.length === maxLines - 1) {
        const rest = [cur, ...words.slice(i + 1)].join(" ");
        lines.push(rest.length > maxChars ? `${rest.slice(0, maxChars - 1)}…` : rest);
        return lines;
      }
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, maxLines);
}

interface PositionedNode {
  node: FlowNode;
  rank: number;
  order: number;
  x: number;
  y: number;
  w: number;
  h: number;
  labelLines: string[];
  subLines: string[];
}

function layoutFlowGraph(graph: FlowGraph, compact: boolean): {
  positioned: Map<string, PositionedNode>;
  backEdgeIndices: Set<number>;
  groupBoxes: Array<{ title: string; x: number; y: number; w: number; h: number }>;
  width: number;
  height: number;
} {
  const ids = graph.nodes.map((n) => n.id);
  const adj = new Map<string, Array<{ to: string; edgeIdx: number }>>();
  for (const id of ids) adj.set(id, []);
  graph.edges.forEach((e, idx) => {
    if (e.from !== e.to) adj.get(e.from)?.push({ to: e.to, edgeIdx: idx });
  });

  // 1. Identify cycle back-edges via DFS so longest-path ranking never loops
  const state = new Map<string, number>(); // 0=unvisited, 1=visiting, 2=done
  const backEdgeIndices = new Set<number>();
  const dfs = (u: string) => {
    state.set(u, 1);
    for (const { to, edgeIdx } of adj.get(u) || []) {
      const st = state.get(to) || 0;
      if (st === 1) {
        backEdgeIndices.add(edgeIdx);
      } else if (st === 0) {
        dfs(to);
      }
    }
    state.set(u, 2);
  };
  for (const id of ids) {
    if (!state.get(id)) dfs(id);
  }
  // Self-loops are also back-edges
  graph.edges.forEach((e, idx) => {
    if (e.from === e.to) backEdgeIndices.add(idx);
  });

  // 2. Longest-path rank assignment on the DAG of forward edges
  const rank = new Map<string, number>();
  const inDeg = new Map<string, number>();
  const fwdAdj = new Map<string, string[]>();
  const revAdj = new Map<string, string[]>();
  for (const id of ids) {
    rank.set(id, 0);
    inDeg.set(id, 0);
    fwdAdj.set(id, []);
    revAdj.set(id, []);
  }
  graph.edges.forEach((e, idx) => {
    if (backEdgeIndices.has(idx)) return;
    fwdAdj.get(e.from)?.push(e.to);
    revAdj.get(e.to)?.push(e.from);
    inDeg.set(e.to, (inDeg.get(e.to) || 0) + 1);
  });

  const queue: string[] = ids.filter((id) => (inDeg.get(id) || 0) === 0);
  const visited = new Set<string>();
  while (queue.length > 0) {
    const u = queue.shift()!;
    visited.add(u);
    const ru = rank.get(u) || 0;
    for (const v of fwdAdj.get(u) || []) {
      if (ru + 1 > (rank.get(v) || 0)) rank.set(v, ru + 1);
      const nextIn = (inDeg.get(v) || 1) - 1;
      inDeg.set(v, nextIn);
      if (nextIn === 0) queue.push(v);
    }
  }

  // Group nodes by rank
  const maxRank = Math.max(0, ...Array.from(rank.values()));
  const layers: string[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const id of ids) {
    layers[rank.get(id) || 0].push(id);
  }

  // 3. Barycenter crossing minimization (2 forward + backward sweeps)
  const posInLayer = new Map<string, number>();
  const refreshPos = () => {
    for (const layer of layers) {
      layer.forEach((id, i) => posInLayer.set(id, i));
    }
  };
  refreshPos();
  for (let pass = 0; pass < 2; pass++) {
    for (let r = 1; r < layers.length; r++) {
      layers[r].sort((a, b) => {
        const pa = revAdj.get(a) || [];
        const pb = revAdj.get(b) || [];
        const ba = pa.length ? pa.reduce((s, p) => s + (posInLayer.get(p) ?? 0), 0) / pa.length : posInLayer.get(a) ?? 0;
        const bb = pb.length ? pb.reduce((s, p) => s + (posInLayer.get(p) ?? 0), 0) / pb.length : posInLayer.get(b) ?? 0;
        return ba - bb;
      });
      refreshPos();
    }
    for (let r = layers.length - 2; r >= 0; r--) {
      layers[r].sort((a, b) => {
        const ca = fwdAdj.get(a) || [];
        const cb = fwdAdj.get(b) || [];
        const ba = ca.length ? ca.reduce((s, c) => s + (posInLayer.get(c) ?? 0), 0) / ca.length : posInLayer.get(a) ?? 0;
        const bb = cb.length ? cb.reduce((s, c) => s + (posInLayer.get(c) ?? 0), 0) / cb.length : posInLayer.get(b) ?? 0;
        return ba - bb;
      });
      refreshPos();
    }
  }

  // 4. Measure each node accurately
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const maxChars = compact ? 15 : 20;
  const positioned = new Map<string, PositionedNode>();
  const charW = compact ? 6.6 : 7.1;

  for (let r = 0; r < layers.length; r++) {
    layers[r].forEach((id, ord) => {
      const node = nodeById.get(id)!;
      const labelLines = wrapText(
        node.label,
        node.shape === "circle" ? 11 : node.shape === "diamond" ? 14 : maxChars,
        3
      );
      const subLines = node.sub ? wrapText(node.sub, maxChars + 4, 2) : [];
      const longestLabel = Math.max(...labelLines.map((l) => l.length));
      const longestSub = subLines.length ? Math.max(...subLines.map((l) => l.length)) : 0;
      const textW = Math.max(longestLabel * charW, longestSub * (charW * 0.85));

      let w = Math.max(compact ? 92 : 112, Math.min(compact ? 168 : 210, Math.ceil(textW + 30)));
      let h = Math.max(compact ? 42 : 46, labelLines.length * 16 + subLines.length * 14 + (subLines.length ? 22 : 18));

      if (node.shape === "circle") {
        const d = Math.max(58, Math.min(96, Math.ceil(Math.max(textW + 28, h + 18))));
        w = d;
        h = d;
      } else if (node.shape === "diamond") {
        w = Math.max(108, Math.ceil(w * 1.18));
        h = Math.max(66, Math.ceil(h * 1.38));
      } else if (node.shape === "db") {
        h += 12;
      }

      positioned.set(id, { node, rank: r, order: ord, x: 0, y: 0, w, h, labelLines, subLines });
    });
  }

  // 5. Assign coordinates cleanly for LR or TB
  const hasEdgeLabels = graph.edges.some((e) => Boolean(e.label));
  const hasGroups = graph.groups.length > 0;
  const hasBackEdges = backEdgeIndices.size > 0;
  const backCount = backEdgeIndices.size;
  const hasSelfLoop = graph.edges.some((e) => e.from === e.to);
  const padX = hasGroups ? 34 : 24;
  const padTop =
    (hasGroups ? 42 : 24) +
    (hasSelfLoop ? 26 : 0) +
    (hasBackEdges && graph.direction === "lr" ? 24 + Math.max(0, backCount - 1) * 14 : 0);
  const padBottom =
    (hasGroups ? 34 : 24) +
    (hasBackEdges && graph.direction === "lr" ? 28 + Math.max(0, backCount - 1) * 14 : 0);
  const rankGap =
    graph.direction === "lr"
      ? hasEdgeLabels
        ? compact
          ? 64
          : 82
        : compact
          ? 46
          : 60
      : hasEdgeLabels
        ? 56
        : 44;
  const laneGap = compact ? 22 : 28;

  if (graph.direction === "lr") {
    const colWidths = layers.map((layer) => Math.max(...layer.map((id) => positioned.get(id)!.w), 96));
    const colHeights = layers.map(
      (layer) => layer.reduce((s, id) => s + positioned.get(id)!.h, 0) + Math.max(0, layer.length - 1) * laneGap
    );
    const maxColH = Math.max(...colHeights, 60);

    let cx = padX;
    for (let r = 0; r < layers.length; r++) {
      let cy = padTop + (maxColH - colHeights[r]) / 2;
      for (const id of layers[r]) {
        const pn = positioned.get(id)!;
        pn.x = cx + (colWidths[r] - pn.w) / 2;
        pn.y = cy;
        cy += pn.h + laneGap;
      }
      cx += colWidths[r] + rankGap;
    }
  } else {
    const rowHeights = layers.map((layer) => Math.max(...layer.map((id) => positioned.get(id)!.h), 46));
    const rowWidths = layers.map(
      (layer) => layer.reduce((s, id) => s + positioned.get(id)!.w, 0) + Math.max(0, layer.length - 1) * laneGap
    );
    const maxRowW = Math.max(...rowWidths, 0);

    let cy = padTop;
    for (let r = 0; r < layers.length; r++) {
      let cx = padX + (maxRowW - rowWidths[r]) / 2;
      for (const id of layers[r]) {
        const pn = positioned.get(id)!;
        pn.x = cx;
        pn.y = cy + (rowHeights[r] - pn.h) / 2;
        cx += pn.w + laneGap;
      }
      cy += rowHeights[r] + rankGap;
    }
  }

  // 6. Compute group bounding boxes
  const groupBoxes: Array<{ title: string; x: number; y: number; w: number; h: number }> = [];
  for (const g of graph.groups) {
    const members = g.nodeIds.map((id) => positioned.get(id)).filter((x): x is PositionedNode => Boolean(x));
    if (!members.length) continue;
    const minX = Math.min(...members.map((m) => m.x)) - 16;
    const minY = Math.min(...members.map((m) => m.y)) - 30;
    const maxX = Math.max(...members.map((m) => m.x + m.w)) + 16;
    const maxY = Math.max(...members.map((m) => m.y + m.h)) + 16;
    groupBoxes.push({ title: g.title, x: minX, y: minY, w: maxX - minX, h: maxY - minY });
  }

  // Normalize min coordinates if group boxes pushed past top/left padding
  let shiftX = 0;
  let shiftY = 0;
  for (const gb of groupBoxes) {
    if (gb.x < 16) shiftX = Math.max(shiftX, 16 - gb.x);
    if (gb.y < 16) shiftY = Math.max(shiftY, 16 - gb.y);
  }
  if (shiftX > 0 || shiftY > 0) {
    for (const pn of positioned.values()) {
      pn.x += shiftX;
      pn.y += shiftY;
    }
    for (const gb of groupBoxes) {
      gb.x += shiftX;
      gb.y += shiftY;
    }
  }

  const allLeft = [
    ...Array.from(positioned.values()).map((p) => p.x),
    ...groupBoxes.map((g) => g.x),
  ];
  const allRight = [
    ...Array.from(positioned.values()).map((p) => p.x + p.w),
    ...groupBoxes.map((g) => g.x + g.w),
  ];
  const allBottom = [
    ...Array.from(positioned.values()).map((p) => p.y + p.h),
    ...groupBoxes.map((g) => g.y + g.h),
  ];

  const minLeft = allLeft.length ? Math.min(...allLeft) : padX;
  const maxRight = allRight.length ? Math.max(...allRight) : padX;
  const tbBackCount = graph.edges.reduce((n, e, idx) => (backEdgeIndices.has(idx) && e.from !== e.to ? n + 1 : n), 0);
  const maxBackLabelW = graph.edges.reduce(
    (mx, e, idx) => (backEdgeIndices.has(idx) && e.from !== e.to && e.label ? Math.max(mx, e.label.length * 6.5) : mx),
    0
  );
  const extraRight =
    tbBackCount > 0 && graph.direction === "tb" ? 42 + Math.max(0, tbBackCount - 1) * 18 + Math.ceil(maxBackLabelW * 0.5) : 0;
  // Account for TB forward and self-loop edge labels that may extend past node edges
  let leftExtent = minLeft;
  let rightExtent = maxRight + extraRight;
  if (graph.direction === "tb") {
    for (let idx = 0; idx < graph.edges.length; idx++) {
      const e = graph.edges[idx];
      if (!e.label || (e.from !== e.to && backEdgeIndices.has(idx))) continue;
      const a = positioned.get(e.from);
      const b = positioned.get(e.to);
      if (!a || !b || (e.from !== e.to && b.rank <= a.rank)) continue;
      const lx = e.from === e.to ? a.x + a.w / 2 : (a.x + a.w / 2 + b.x + b.w / 2) / 2;
      const halfW = Math.max(28, e.label.length * 6.2 + 12) / 2 + 2;
      leftExtent = Math.min(leftExtent, lx - halfW);
      rightExtent = Math.max(rightExtent, lx + halfW);
    }
  }
  const sidePad = hasGroups ? 16 : padX;
  const rawW = Math.ceil(rightExtent - leftExtent + sidePad * 2);
  const width = Math.max(120, rawW);
  const recenterX = sidePad - leftExtent + (width - rawW) / 2;
  if (Math.abs(recenterX) > 0.1) {
    for (const pn of positioned.values()) pn.x += recenterX;
    for (const gb of groupBoxes) gb.x += recenterX;
  }
  const height = Math.max(120, Math.ceil(Math.max(...allBottom, 90) + padBottom));

  return { positioned, backEdgeIndices, groupBoxes, width, height };
}

function toneStyle(tone: FlowNodeTone): { fill: string; stroke: string; ink: string; subInk: string } {
  switch (tone) {
    case "accent":
      return { fill: "var(--av-s1)", stroke: "var(--av-s1)", ink: "var(--av-s1-ink)", subInk: "var(--av-s1-ink)" };
    case "secondary":
      return { fill: "var(--av-s2)", stroke: "var(--av-s2)", ink: "var(--av-s2-ink)", subInk: "var(--av-s2-ink)" };
    case "tertiary":
      return { fill: "var(--av-s3)", stroke: "var(--av-s3)", ink: "var(--av-s3-ink)", subInk: "var(--av-s3-ink)" };
    case "positive":
      return { fill: "var(--av-positive-bg)", stroke: "var(--av-positive)", ink: "var(--av-ink)", subInk: "var(--av-positive)" };
    case "warning":
      return { fill: "var(--av-warning-bg)", stroke: "var(--av-warning)", ink: "var(--av-ink)", subInk: "var(--av-warning)" };
    case "negative":
      return { fill: "var(--av-negative-bg)", stroke: "var(--av-negative)", ink: "var(--av-ink)", subInk: "var(--av-negative)" };
    case "muted":
      return { fill: "var(--av-well)", stroke: "var(--av-border)", ink: "var(--av-muted)", subInk: "var(--av-muted)" };
    default:
      return { fill: "var(--av-surface)", stroke: "var(--av-border)", ink: "var(--av-ink)", subInk: "var(--av-muted)" };
  }
}

function renderNodeShape(pn: PositionedNode): string {
  const { x, y, w, h, node } = pn;
  const st = toneStyle(node.tone);
  const sw = node.tone === "default" || node.tone === "muted" ? 1.25 : 1.4;

  switch (node.shape) {
    case "pill":
      return `<rect class="av-flow-shape" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${(h / 2).toFixed(1)}" fill="${st.fill}" stroke="${st.stroke}" stroke-width="${sw}"/>`;
    case "circle": {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const r = Math.min(w, h) / 2;
      return `<circle class="av-flow-shape" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${st.fill}" stroke="${st.stroke}" stroke-width="${sw}"/>`;
    }
    case "diamond": {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const pts = `${cx.toFixed(1)},${y.toFixed(1)} ${(x + w).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(y + h).toFixed(1)} ${x.toFixed(1)},${cy.toFixed(1)}`;
      return `<polygon class="av-flow-shape" points="${pts}" fill="${st.fill}" stroke="${st.stroke}" stroke-width="${sw}" stroke-linejoin="round"/>`;
    }
    case "db": {
      const ry = 7;
      const rx = w / 2;
      const cx = x + rx;
      const bodyTop = y + ry;
      const bodyBot = y + h - ry;
      const d = `M ${x.toFixed(1)} ${bodyTop.toFixed(1)} L ${x.toFixed(1)} ${bodyBot.toFixed(1)} A ${rx.toFixed(1)} ${ry} 0 0 0 ${(x + w).toFixed(1)} ${bodyBot.toFixed(1)} L ${(x + w).toFixed(1)} ${bodyTop.toFixed(1)} Z`;
      return (
        `<path class="av-flow-shape" d="${d}" fill="${st.fill}" stroke="${st.stroke}" stroke-width="${sw}"/>` +
        `<ellipse class="av-flow-shape" cx="${cx.toFixed(1)}" cy="${bodyTop.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry}" fill="${st.fill}" stroke="${st.stroke}" stroke-width="${sw}"/>`
      );
    }
    default:
      return `<rect class="av-flow-shape" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="10" fill="${st.fill}" stroke="${st.stroke}" stroke-width="${sw}"/>`;
  }
}

export function renderFlow(spec: VizSpec, theme: ResolvedTheme, opts?: RenderOptions): string {
  const graph = spec.flowGraph;
  if (!graph || graph.nodes.length === 0) {
    return `<div class="av-card"><div class="av-error">Flow diagram needs at least one node or edge (for example: A[Client] -&gt; B[Server]).</div></div>`;
  }

  const compact = Boolean(opts?.compact);
  let activeGraph = graph;
  let layout = layoutFlowGraph(activeGraph, compact);
  // Keep node labels >= 11px in narrow panes (e.g. 310pt mobile/side panels):
  // flip lr -> tb when lr would scale 12.5px labels below 11px.
  const minTextScale = 11 / 12.5;
  if (
    activeGraph.direction === "lr" &&
    opts?.width &&
    opts.width > 0 &&
    Math.ceil(layout.width * minTextScale) > opts.width
  ) {
    const tbGraph: FlowGraph = { ...graph, direction: "tb" };
    const tbLayout = layoutFlowGraph(tbGraph, compact);
    if (tbLayout.width < layout.width) {
      activeGraph = tbGraph;
      layout = tbLayout;
    }
  }
  const { positioned, backEdgeIndices, groupBoxes, width, height } = layout;
  const minReadableW = Math.ceil(width * minTextScale);
  const markerId = nextId("av-arr");
  const markerStartId = `${markerId}-s`;

  const defs =
    `<defs>` +
      `<marker id="${markerId}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">` +
        `<path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--av-muted)"/>` +
      `</marker>` +
      `<marker id="${markerStartId}" viewBox="0 0 10 10" refX="1.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">` +
        `<path d="M 9 1.5 L 1.5 5 L 9 8.5 z" fill="var(--av-muted)"/>` +
      `</marker>` +
    `</defs>`;

  const groupsSvg = groupBoxes
    .map(
      (g) =>
        `<g class="av-flow-group">` +
          `<rect class="av-flow-group-box" x="${g.x.toFixed(1)}" y="${g.y.toFixed(1)}" width="${g.w.toFixed(1)}" height="${g.h.toFixed(1)}" rx="13" fill="var(--av-well)" stroke="var(--av-border)" stroke-width="1" stroke-dasharray="4 3"/>` +
          `<text class="av-flow-group-title" x="${(g.x + 12).toFixed(1)}" y="${(g.y + 17).toFixed(1)}">${esc(g.title)}</text>` +
        `</g>`
    )
    .join("");

  // Compute vertical bounds of all nodes for clean non-overlapping back-edge arcs
  const minNodeY = Math.min(...Array.from(positioned.values()).map((p) => p.y));
  const maxNodeBottom = Math.max(...Array.from(positioned.values()).map((p) => p.y + p.h));
  let topArcSlot = 0;
  let botArcSlot = 0;
  let rightArcSlot = 0;

  const edgesSvg = graph.edges
    .map((e, idx) => {
      const a = positioned.get(e.from);
      const b = positioned.get(e.to);
      if (!a || !b) return "";

      const isBack = backEdgeIndices.has(idx);
      let d = "";
      let lx = 0;
      let ly = 0;

      if (e.from === e.to) {
        const sx = a.x + a.w * 0.72;
        const sy = a.y;
        const ex = a.x + a.w * 0.28;
        d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${(sx + 14).toFixed(1)} ${(sy - 32).toFixed(1)} ${(ex - 14).toFixed(1)} ${(sy - 32).toFixed(1)} ${ex.toFixed(1)} ${(sy - 2).toFixed(1)}`;
        lx = a.x + a.w / 2;
        ly = sy - 28;
      } else if (activeGraph.direction === "lr") {
        if (isBack || b.rank <= a.rank) {
          // Route lower-half feedback loops cleanly BELOW all nodes, upper-half cleanly ABOVE all nodes
          const routeBelow = a.y + a.h / 2 > b.y + b.h / 2 + 8;
          const sx = a.x + a.w / 2;
          const ex = b.x + b.w / 2;
          if (routeBelow) {
            const sy = a.y + a.h;
            const ey = b.y + b.h;
            const arcY = maxNodeBottom + 22 + botArcSlot * 16;
            botArcSlot++;
            d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${sx.toFixed(1)} ${arcY.toFixed(1)} ${ex.toFixed(1)} ${arcY.toFixed(1)} ${ex.toFixed(1)} ${(ey + 2).toFixed(1)}`;
            lx = (sx + ex) / 2;
            ly = arcY - 2;
          } else {
            const sy = a.y;
            const ey = b.y;
            const arcY = minNodeY - 24 - topArcSlot * 16;
            topArcSlot++;
            d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${sx.toFixed(1)} ${arcY.toFixed(1)} ${ex.toFixed(1)} ${arcY.toFixed(1)} ${ex.toFixed(1)} ${(ey - 2).toFixed(1)}`;
            lx = (sx + ex) / 2;
            ly = arcY + 4;
          }
        } else {
          const sx = a.x + a.w;
          const sy = a.y + a.h / 2;
          const ex = b.x;
          const ey = b.y + b.h / 2;
          const dx = Math.max(24, (ex - sx) * 0.48);
          d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${(sx + dx).toFixed(1)} ${sy.toFixed(1)} ${(ex - dx).toFixed(1)} ${ey.toFixed(1)} ${(ex - 2).toFixed(1)} ${ey.toFixed(1)}`;
          lx = (sx + ex) / 2;
          ly = (sy + ey) / 2 - (Math.abs(ey - sy) < 6 ? 8 : 0);
        }
      } else {
        if (isBack || b.rank <= a.rank) {
          const sx = a.x + a.w;
          const sy = a.y + a.h / 2;
          const ex = b.x + b.w;
          const ey = b.y + b.h / 2;
          const arcX = Math.max(sx, ex) + 32 + rightArcSlot * 18;
          rightArcSlot++;
          d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${arcX.toFixed(1)} ${sy.toFixed(1)} ${arcX.toFixed(1)} ${ey.toFixed(1)} ${(ex + 2).toFixed(1)} ${ey.toFixed(1)}`;
          lx = arcX - 2;
          ly = (sy + ey) / 2;
        } else {
          const sx = a.x + a.w / 2;
          const sy = a.y + a.h;
          const ex = b.x + b.w / 2;
          const ey = b.y;
          const dy = Math.max(20, (ey - sy) * 0.48);
          d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${sx.toFixed(1)} ${(sy + dy).toFixed(1)} ${ex.toFixed(1)} ${(ey - dy).toFixed(1)} ${ex.toFixed(1)} ${(ey - 2).toFixed(1)}`;
          lx = (sx + ex) / 2;
          ly = (sy + ey) / 2;
        }
      }

      const dashAttr = e.style === "dashed" ? ` stroke-dasharray="5 4"` : "";
      const startMarker = e.style === "bi" ? ` marker-start="url(#${markerStartId})"` : "";
      const labelHtml = e.label
        ? (() => {
            const labelW = Math.max(28, e.label.length * 6.2 + 12);
            return (
              `<rect class="av-flow-edge-bg" x="${(lx - labelW / 2).toFixed(1)}" y="${(ly - 9.5).toFixed(1)}" width="${labelW.toFixed(1)}" height="18" rx="9" fill="var(--av-surface)" stroke="var(--av-border)" stroke-width="0.75"/>` +
              `<text class="av-flow-edge-label" x="${lx.toFixed(1)}" y="${(ly + 3.2).toFixed(1)}" text-anchor="middle">${esc(e.label)}</text>`
            );
          })()
        : "";

      return (
        `<g class="av-flow-edge" data-av-flow-edge="1" data-from="${escAttr(e.from)}" data-to="${escAttr(e.to)}">` +
          `<path class="av-flow-path" d="${d}" fill="none" stroke="var(--av-muted)" stroke-width="1.45"${dashAttr}${startMarker} marker-end="url(#${markerId})"/>` +
          labelHtml +
        `</g>`
      );
    })
    .join("");

  const nodesSvg = graph.nodes
    .map((n) => {
      const pn = positioned.get(n.id)!;
      const st = toneStyle(n.tone);
      const cx = pn.x + pn.w / 2;
      const totalTextH = pn.labelLines.length * 16 + pn.subLines.length * 13 + (pn.subLines.length ? 3 : 0);
      const topOffset = n.shape === "db" ? 5 : 0;
      let ty = pn.y + topOffset + (pn.h - topOffset - totalTextH) / 2 + 12;

      const labelSvg = pn.labelLines
        .map((line) => {
          const out = `<text class="av-flow-label" x="${cx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" fill="${st.ink}">${esc(line)}</text>`;
          ty += 16;
          return out;
        })
        .join("");

      const subSvg = pn.subLines.length
        ? (() => {
            ty += 2;
            return pn.subLines
              .map((line) => {
                const out = `<text class="av-flow-sub" x="${cx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" fill="${st.subInk}" opacity="${n.tone === "accent" || n.tone === "secondary" || n.tone === "tertiary" ? "0.84" : "0.9"}">${esc(line)}</text>`;
                ty += 13;
                return out;
              })
              .join("");
          })()
        : "";

      const tip = n.sub ? `${n.label}: ${n.sub}` : n.label;
      return (
        `<g class="av-flow-node" data-av-flow-node="${escAttr(n.id)}" data-tip="${escAttr(tip)}" tabindex="0" role="group" aria-label="${escAttr(tip)}">` +
          renderNodeShape(pn) +
          labelSvg +
          subSvg +
        `</g>`
      );
    })
    .join("");

  const svg =
    `<svg class="av-svg av-flow-svg" viewBox="0 0 ${width} ${height}" style="min-width:${minReadableW}px;max-width:${width}px;margin:0 auto" role="img" aria-label="${escAttr(spec.title || "Flow diagram")}">` +
      defs +
      groupsSvg +
      edgesSvg +
      nodesSvg +
    `</svg>`;

  return wrapCard({ spec, theme, bodyHtml: svg, renderOptions: opts, hasSvg: true });
}
