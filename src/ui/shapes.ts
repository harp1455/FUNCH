// Outlines of the placeholder frames and buttons (docs/ui/ui-direction.md §3.2, §3.11, §7).
// Each returns polygon points from the shape's top-left (0,0), for Graphics.fillPoints. When the
// UI art kit arrives (Task 17) a 9-slice image replaces the drawing, and these go unused.
// Pure: no Phaser, so it is unit-tested in Node.

/** A point. Phaser's Graphics.fillPoints / strokePoints take these as they are. */
export type Pt = { x: number; y: number };

/**
 * The horizontal lean of an `h`-tall edge tilted `deg` degrees: the doc's 12° blade is 22 at 104.
 * @example bladePoints(480, 104, slantOffset(104, theme.shape.slantDeg))
 */
export function slantOffset(h: number, deg: number): number {
  return h * Math.tan((deg * Math.PI) / 180);
}

/** Primary "blade": a parallelogram, the top edge pushed right by `slant`. @example bladePoints(480, 104, 22) */
export function bladePoints(w: number, h: number, slant: number): Pt[] {
  return [{ x: slant, y: 0 }, { x: w, y: 0 }, { x: w - slant, y: h }, { x: 0, y: h }];
}

/** Secondary "tag": a rectangle with only the top-left corner cut by `cut`. @example tagPoints(280, 88, 16) */
export function tagPoints(w: number, h: number, cut: number): Pt[] {
  return [{ x: cut, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }, { x: 0, y: cut }];
}

/** Danger "notch": a rectangle with both right corners cut by `cut`. @example notchPoints(248, 64, 12) */
export function notchPoints(w: number, h: number, cut: number): Pt[] {
  return [{ x: 0, y: 0 }, { x: w - cut, y: 0 }, { x: w, y: cut }, { x: w, y: h - cut }, { x: w - cut, y: h }, { x: 0, y: h }];
}

/** Default panel frame: top-right and bottom-left corners cut by `cut`. @example framePoints(576, 216, 22) */
export function framePoints(w: number, h: number, cut: number): Pt[] {
  return [{ x: 0, y: 0 }, { x: w - cut, y: 0 }, { x: w, y: cut }, { x: w, y: h }, { x: cut, y: h }, { x: 0, y: h - cut }];
}

/**
 * Inset panel "well": the frame's opposite diagonal (top-left and bottom-right cut), so a well
 * sunk into a frame reads as carved out of it. @example wellPoints(400, 160, 12)
 */
export function wellPoints(w: number, h: number, cut: number): Pt[] {
  return [{ x: cut, y: 0 }, { x: w, y: 0 }, { x: w, y: h - cut }, { x: w - cut, y: h }, { x: 0, y: h }, { x: 0, y: cut }];
}

/** Dialogue frame: only the top-right corner cut by `cut`. @example dialoguePoints(1680, 300, 28) */
export function dialoguePoints(w: number, h: number, cut: number): Pt[] {
  return [{ x: 0, y: 0 }, { x: w - cut, y: 0 }, { x: w, y: cut }, { x: w, y: h }, { x: 0, y: h }];
}

/** Plate: a rectangle with all four corners cut by `cut` (an octagon). @example platePoints(88, 64, 10) */
export function platePoints(w: number, h: number, cut: number): Pt[] {
  return [
    { x: cut, y: 0 }, { x: w - cut, y: 0 }, { x: w, y: cut }, { x: w, y: h - cut },
    { x: w - cut, y: h }, { x: cut, y: h }, { x: 0, y: h - cut }, { x: 0, y: cut },
  ];
}

/**
 * A chevron's three points (arm, tip, arm) with 45° arms of length `arm`, for strokePoints.
 * `right` is the blade's "›"; `left` is the back plate's "‹"; `down` is the dialogue's next mark.
 * @example g.strokePoints(chevronPoints(440, 52, 14, 'right'))
 */
export function chevronPoints(tipX: number, tipY: number, arm: number, dir: 'right' | 'left' | 'down'): Pt[] {
  const d = arm / Math.SQRT2;
  switch (dir) {
    case 'right': return [{ x: tipX - d, y: tipY - d }, { x: tipX, y: tipY }, { x: tipX - d, y: tipY + d }];
    case 'left': return [{ x: tipX + d, y: tipY - d }, { x: tipX, y: tipY }, { x: tipX + d, y: tipY + d }];
    case 'down': return [{ x: tipX - d, y: tipY - d }, { x: tipX, y: tipY }, { x: tipX + d, y: tipY - d }];
  }
}

/** A line segment from `a` to `b`. */
export type Segment = { a: Pt; b: Pt };

/**
 * Hatching for a `w` x `h` rect from its top-left: 45° lines ("/") every `pitch` along the
 * edges, each clipped to the rect. The locked gallery card's faint diagonal fill (§3.12).
 * @example for (const s of diagonalSegments(408, 230, 14)) g.lineBetween(s.a.x, s.a.y, s.b.x, s.b.y);
 */
export function diagonalSegments(w: number, h: number, pitch: number): Segment[] {
  const out: Segment[] = [];
  if (w <= 0 || h <= 0 || pitch <= 0) return out;
  for (let k = pitch; k < w + h; k += pitch) {
    const x0 = Math.max(0, k - h), x1 = Math.min(w, k);
    out.push({ a: { x: x0, y: k - x0 }, b: { x: x1, y: k - x1 } });
  }
  return out;
}

/**
 * The convex polygon with every edge moved inward: by `d`, or by `d[i]` for the edge from point
 * i to point i+1. Chamfers stay parallel, so a border drawn as outer fill + inner fill keeps an
 * even width all the way round.
 * @example insetPolygon(tagPoints(280, 88, 16), theme.shape.edge) // the face inside a 2px edge
 */
export function insetPolygon(points: readonly Pt[], d: number | readonly number[]): Pt[] {
  const n = points.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  const side = area > 0 ? 1 : -1; // y points down: area > 0 is clockwise on screen
  // Each edge as a point moved inward along its normal, plus its direction.
  const lines = points.map((a, i) => {
    const b = points[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const dx = (b.x - a.x) / len, dy = (b.y - a.y) / len;
    const k = typeof d === 'number' ? d : d[i];
    return { x: a.x - dy * k * side, y: a.y + dx * k * side, dx, dy };
  });
  return lines.map((cur, i) => {
    const prev = lines[(i - 1 + n) % n];
    const cross = prev.dx * cur.dy - prev.dy * cur.dx;
    if (Math.abs(cross) < 1e-9) return { x: cur.x, y: cur.y };
    const t = ((cur.x - prev.x) * cur.dy - (cur.y - prev.y) * cur.dx) / cross;
    return { x: prev.x + prev.dx * t, y: prev.y + prev.dy * t };
  });
}

/**
 * The part of a polygon at or left of the vertical line `x` (Sutherland–Hodgman, one edge).
 * Used for a fill that grows left to right inside a cut shape (the danger button's hold).
 * @example g.fillPoints(clipLeftOf(inner, inner[0].x + progress * width), true)
 */
export function clipLeftOf(points: readonly Pt[], x: number): Pt[] {
  const out: Pt[] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i + 1) % n];
    const aIn = a.x <= x, bIn = b.x <= x;
    if (aIn) out.push({ x: a.x, y: a.y });
    if (aIn !== bIn) out.push({ x, y: a.y + ((x - a.x) * (b.y - a.y)) / (b.x - a.x) });
  }
  return out;
}

/** The width of a hairline rule (doc §1.3: code draws flat faces and 1-2px lines only). */
export const HAIRLINE = 1;

/**
 * The dashes of a dashed line from `a` to `b`: `dash` px on, `gap` px off, from `a`; the last
 * dash is cut at `b`. Empty for a zero-length line.
 * @example dashSegments({ x: 0, y: 0 }, { x: 30, y: 0 }, 14, 8) // [0→14, 22→30]
 */
export function dashSegments(a: Pt, b: Pt, dash: number, gap: number): Segment[] {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len === 0 || dash <= 0) return [];
  const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
  const at = (d: number): Pt => ({ x: a.x + ux * d, y: a.y + uy * d });
  const out: Segment[] = [];
  for (let d = 0; d < len; d += dash + Math.max(0, gap)) out.push({ a: at(d), b: at(Math.min(len, d + dash)) });
  return out;
}
