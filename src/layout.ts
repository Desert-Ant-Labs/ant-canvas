/**
 * Deterministic layout utilities: text width estimation, collision-free label placement
 * for scatter plots and direct line end-labels, and Pareto frontier hull computation.
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ScatterLabelCandidate {
  id: number;
  px: number;
  py: number;
  text: string;
  priority: number;
}

export interface PlacedLabel {
  id: number;
  x: number;
  y: number;
  anchor: "start" | "middle" | "end";
  nudged: boolean;
  box: Box;
}

/** Fast, conservative character-width estimate in px for sans-serif / mono SVG text. */
export function estimateTextWidth(text: string, fontSize = 12, mono = false): number {
  let width = 0;
  for (const ch of String(text || "")) {
    if (mono) {
      width += fontSize * 0.62;
    } else if (/[\u3000-\u9fff\uac00-\ud7af]/.test(ch)) {
      width += fontSize * 1.0; // CJK full-width glyphs
    } else if (/[ilI1.,:;|!'` ]/.test(ch)) {
      width += fontSize * 0.34;
    } else if (/[mwMW@%&]/.test(ch)) {
      width += fontSize * 0.84;
    } else if (/[A-Z0-9]/.test(ch)) {
      width += fontSize * 0.64;
    } else {
      width += fontSize * 0.56;
    }
  }
  return Math.ceil(width);
}

function boxesOverlap(a: Box, b: Box, pad = 3): boolean {
  return !(
    a.x + a.w + pad <= b.x ||
    b.x + b.w + pad <= a.x ||
    a.y + a.h + pad <= b.y ||
    b.y + b.h + pad <= a.y
  );
}

function boxInside(b: Box, bounds: Box): boolean {
  return b.x >= bounds.x && b.y >= bounds.y && b.x + b.w <= bounds.x + bounds.w && b.y + b.h <= bounds.y + bounds.h;
}

/**
 * Place labels around scatter points without overlapping each other, any data dot,
 * or crossing outside the plot frame. Uses 12 candidate offsets per point in priority order.
 */
export function placeScatterLabels(
  items: ScatterLabelCandidate[],
  bounds: Box,
  fontSize = 11.5
): Map<number, PlacedLabel> {
  const placed = new Map<number, PlacedLabel>();
  const occupied: Box[] = items.map((pt) => ({
    x: pt.px - 6,
    y: pt.py - 6,
    w: 12,
    h: 12,
  }));

  const sorted = [...items].sort((a, b) => b.priority - a.priority || a.py - b.py || a.px - b.px);
  const labelH = fontSize + 3;

  // Candidate offsets: (dx, dy, anchor, nudged)
  const offsets: Array<[number, number, "start" | "middle" | "end", boolean]> = [
    [10, -6, "start", false],
    [10, 4, "start", false],
    [-10, -6, "end", false],
    [-10, 4, "end", false],
    [0, -13, "middle", false],
    [0, 17, "middle", false],
    [16, -15, "start", true],
    [-16, -15, "end", true],
    [16, 15, "start", true],
    [-16, 15, "end", true],
    [0, -25, "middle", true],
    [0, 28, "middle", true],
  ];

  for (const item of sorted) {
    const w = estimateTextWidth(item.text, fontSize) + 4;
    let best: PlacedLabel | null = null;
    let bestPenalty = Infinity;

    for (const [dx, dy, anchor, nudged] of offsets) {
      const tx = item.px + dx;
      const ty = item.py + dy;
      const bx = anchor === "start" ? tx : anchor === "end" ? tx - w : tx - w / 2;
      const by = ty - fontSize * 0.82;
      const box: Box = { x: bx, y: by, w, h: labelH };

      let penalty = nudged ? 15 : 0;
      if (!boxInside(box, bounds)) {
        const overflow =
          Math.max(0, bounds.x - box.x) +
          Math.max(0, bounds.y - box.y) +
          Math.max(0, box.x + box.w - (bounds.x + bounds.w)) +
          Math.max(0, box.y + box.h - (bounds.y + bounds.h));
        penalty += 120 + overflow * 4;
      }
      for (const occ of occupied) {
        if (boxesOverlap(box, occ, 3)) {
          penalty += 80;
        }
      }
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        best = { id: item.id, x: tx, y: ty, anchor, nudged, box };
        if (penalty === 0) break;
      }
    }

    if (best) {
      // Clamp cleanly inside bounds if even the best candidate slightly touched an edge
      const clampedX = Math.max(bounds.x + 2, Math.min(bounds.x + bounds.w - best.box.w - 2, best.box.x));
      const clampedY = Math.max(bounds.y + 2, Math.min(bounds.y + bounds.h - best.box.h - 2, best.box.y));
      const shiftX = clampedX - best.box.x;
      const shiftY = clampedY - best.box.y;
      best.x += shiftX;
      best.y += shiftY;
      best.box.x = clampedX;
      best.box.y = clampedY;
      occupied.push(best.box);
      placed.set(item.id, best);
    }
  }

  return placed;
}

/**
 * Resolve vertical collisions among right-side direct line end-labels using
 * a single-pass force relaxation clamped to [minY, maxY].
 */
export function resolveVerticalLabels(
  items: Array<{ id: number; y: number }>,
  minGap: number,
  minY: number,
  maxY: number
): Map<number, number> {
  const arr = [...items]
    .sort((a, b) => a.y - b.y)
    .map((x) => ({ id: x.id, y: Math.max(minY, Math.min(maxY, x.y)) }));

  for (let pass = 0; pass < 8; pass++) {
    for (let i = 1; i < arr.length; i++) {
      const diff = arr[i].y - arr[i - 1].y;
      if (diff < minGap) {
        const push = (minGap - diff) / 2;
        arr[i - 1].y -= push;
        arr[i].y += push;
      }
    }
    // Clamp top & bottom sequentially
    if (arr.length > 0 && arr[0].y < minY) {
      arr[0].y = minY;
      for (let i = 1; i < arr.length; i++) {
        if (arr[i].y - arr[i - 1].y < minGap) arr[i].y = arr[i - 1].y + minGap;
      }
    }
    if (arr.length > 0 && arr[arr.length - 1].y > maxY) {
      arr[arr.length - 1].y = maxY;
      for (let i = arr.length - 2; i >= 0; i--) {
        if (arr[i + 1].y - arr[i].y < minGap) arr[i].y = arr[i + 1].y - minGap;
      }
    }
  }

  return new Map(arr.map((x) => [x.id, x.y]));
}

/** Compute the non-dominated Pareto frontier points ordered left-to-right by x. */
export function paretoFrontier<T extends { x: number; y: number }>(
  points: T[],
  direction: "up-left" | "up-right" | "down-left" | "down-right"
): T[] {
  const wantLowX = direction.endsWith("left");
  const wantHighY = direction.startsWith("up");
  const nonDominated = points.filter((p) => {
    return !points.some((q) => {
      if (q === p) return false;
      const betterOrEqX = wantLowX ? q.x <= p.x : q.x >= p.x;
      const betterOrEqY = wantHighY ? q.y >= p.y : q.y <= p.y;
      const strictlyBetter = (wantLowX ? q.x < p.x : q.x > p.x) || (wantHighY ? q.y > p.y : q.y < p.y);
      return betterOrEqX && betterOrEqY && strictlyBetter;
    });
  });
  return nonDominated.sort((a, b) => a.x - b.x || (wantHighY ? b.y - a.y : a.y - b.y));
}
