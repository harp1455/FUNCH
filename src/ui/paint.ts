// 2D-canvas painting helpers for the drawn stages and foes (ui/stagePaint.ts, ui/foePaint.ts):
// smooth outlines, fur and jagged edges, glows and grain. Pure canvas: no Phaser, no randomness
// that changes from one drawing to the next (noise() is seeded).
import type { Pt } from './shapes';

/** A 2D canvas context to paint on. */
export type Ctx = CanvasRenderingContext2D;

/** A repeatable stream of numbers in 0..1. @example const n = noise(7); n() */
export function noise(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Points along a closed (or open) smooth curve through `pts` (Catmull-Rom), `step` samples per span. */
export function smooth(pts: readonly Pt[], step = 10, closed = true): Pt[] {
  const n = pts.length, out: Pt[] = [];
  const at = (i: number): Pt => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < step; k++) {
      const t = k / step, t2 = t * t, t3 = t2 * t;
      const f = (p: number, q: number, r: number, s: number): number =>
        0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t2 + (3 * q - p - 3 * r + s) * t3);
      out.push({ x: f(a.x, b.x, c.x, d.x), y: f(a.y, b.y, c.y, d.y) });
    }
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}

/** Traces a polygon (closed) as the current path. */
export function trace(c: Ctx, pts: readonly Pt[], closed = true): void {
  c.beginPath();
  pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
  if (closed) c.closePath();
}

/** Fills a polygon. */
export function fill(c: Ctx, pts: readonly Pt[], style: string | CanvasGradient): void {
  trace(c, pts);
  c.fillStyle = style;
  c.fill();
}

/** Strokes a polyline (round joins). */
export function line(c: Ctx, pts: readonly Pt[], style: string | CanvasGradient, width: number, closed = false): void {
  trace(c, pts, closed);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.lineWidth = width;
  c.strokeStyle = style;
  c.stroke();
}

/**
 * A closed curve's outline as tufts of fur: every `every` px a spike `size` long, leaning by `lean`
 * (radians) from the outward normal, uneven by the seeded noise.
 */
export function fur(pts: readonly Pt[], size: number, every: number, lean: number, seed: number): Pt[] {
  const n = pts.length, rnd = noise(seed), out: Pt[] = [];
  let area = 0;
  for (let i = 0; i < n; i++) area += pts[i].x * pts[(i + 1) % n].y - pts[(i + 1) % n].x * pts[i].y;
  const side = area > 0 ? 1 : -1;
  let run = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], len = Math.hypot(b.x - a.x, b.y - a.y);
    out.push(a);
    run += len;
    if (run < every || len === 0) continue;
    run = 0;
    const ang = Math.atan2(b.y - a.y, b.x - a.x) - (Math.PI / 2) * side + lean, s = size * (0.55 + 0.7 * rnd());
    out.push({ x: (a.x + b.x) / 2 + Math.cos(ang) * s, y: (a.y + b.y) / 2 + Math.sin(ang) * s });
  }
  return out;
}

/** Runs `paint` with a glow of `color` round everything it draws. */
export function glow(c: Ctx, color: string, blur: number, paint: () => void): void {
  c.save();
  c.shadowColor = color;
  c.shadowBlur = blur;
  paint();
  c.restore();
}

/** Runs `paint` clipped to a polygon. */
export function within(c: Ctx, pts: readonly Pt[], paint: () => void): void {
  c.save();
  trace(c, pts);
  c.clip();
  paint();
  c.restore();
}

/** A vertical gradient from `y0` to `y1`. */
export function vgrad(c: Ctx, y0: number, y1: number, stops: readonly (readonly [number, string])[]): CanvasGradient {
  const g = c.createLinearGradient(0, y0, 0, y1);
  for (const [at, col] of stops) g.addColorStop(at, col);
  return g;
}

/** A soft round light at (x, y). */
export function light(c: Ctx, x: number, y: number, r: number, stops: readonly (readonly [number, string])[]): void {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  for (const [at, col] of stops) g.addColorStop(at, col);
  c.fillStyle = g;
  c.fillRect(x - r, y - r, 2 * r, 2 * r);
}

/** A jagged glowing crack from `a` to `b`, `kinks` corners, uneven by `seed`. */
export function crack(c: Ctx, a: Pt, b: Pt, kinks: number, spread: number, width: number, hot: string, core: string, seed: number): void {
  const rnd = noise(seed), pts: Pt[] = [a];
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
  for (let i = 1; i < kinks; i++) {
    const t = i / kinks, o = (rnd() - 0.5) * 2 * spread;
    pts.push({ x: a.x + (b.x - a.x) * t + nx * o, y: a.y + (b.y - a.y) * t + ny * o });
  }
  pts.push(b);
  glow(c, hot, width * 4, () => line(c, pts, hot, width));
  line(c, pts, core, width * 0.4);
}
