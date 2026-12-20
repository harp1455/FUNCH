// Vitest: the placeholder frame and button outlines of docs/ui/ui-direction.md §3.2 and §7.
import { describe, expect, it } from 'vitest';
import {
  bladePoints, chevronPoints, clipLeftOf, dashSegments, diagonalSegments, dialoguePoints, framePoints, insetPolygon, notchPoints, platePoints,
  slantOffset, tagPoints, wellPoints, type Pt,
} from '../../../src/ui/shapes';

const near = (a: Pt[], b: Pt[]): void => {
  expect(a.length).toBe(b.length);
  a.forEach((p, i) => {
    expect(p.x).toBeCloseTo(b[i].x, 6);
    expect(p.y).toBeCloseTo(b[i].y, 6);
  });
};

describe('slantOffset', () => {
  it('is the 12 degree lean of a 104 high blade: about 22 (doc §3.2)', () => {
    expect(slantOffset(104, 12)).toBeCloseTo(22.1, 1);
    expect(slantOffset(104, 0)).toBe(0);
  });
});

describe('outlines', () => {
  it('blade: a parallelogram whose top edge is pushed right by the slant', () => {
    near(bladePoints(480, 104, 22), [{ x: 22, y: 0 }, { x: 480, y: 0 }, { x: 458, y: 104 }, { x: 0, y: 104 }]);
  });

  it('tag: only the top-left corner is cut', () => {
    near(tagPoints(280, 88, 16), [{ x: 16, y: 0 }, { x: 280, y: 0 }, { x: 280, y: 88 }, { x: 0, y: 88 }, { x: 0, y: 16 }]);
  });

  it('notch: both right corners are cut', () => {
    near(notchPoints(248, 64, 12), [
      { x: 0, y: 0 }, { x: 236, y: 0 }, { x: 248, y: 12 }, { x: 248, y: 52 }, { x: 236, y: 64 }, { x: 0, y: 64 },
    ]);
  });

  it('frame: top-right and bottom-left corners are cut', () => {
    near(framePoints(320, 200, 22), [
      { x: 0, y: 0 }, { x: 298, y: 0 }, { x: 320, y: 22 }, { x: 320, y: 200 }, { x: 22, y: 200 }, { x: 0, y: 178 },
    ]);
  });

  it('well (inset panel): the opposite diagonal, top-left and bottom-right', () => {
    near(wellPoints(200, 100, 12), [
      { x: 12, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 88 }, { x: 188, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 12 },
    ]);
  });

  it('dialogue frame: only the top-right corner is cut', () => {
    near(dialoguePoints(1680, 300, 28), [{ x: 0, y: 0 }, { x: 1652, y: 0 }, { x: 1680, y: 28 }, { x: 1680, y: 300 }, { x: 0, y: 300 }]);
  });

  it('a zero cut degenerates to the plain rectangle corners (no NaN)', () => {
    for (const p of tagPoints(10, 10, 0)) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
  });
});

describe('chevronPoints', () => {
  it('right: two 45 degree arms meeting at the tip', () => {
    const [a, tip, b] = chevronPoints(100, 50, 10, 'right');
    expect(tip).toEqual({ x: 100, y: 50 });
    expect(a.x).toBeCloseTo(100 - 10 / Math.SQRT2, 6);
    expect(a.y).toBeCloseTo(50 - 10 / Math.SQRT2, 6);
    expect(b.y).toBeCloseTo(50 + 10 / Math.SQRT2, 6);
  });

  it('down: the tip is the lowest point', () => {
    const [a, tip, b] = chevronPoints(0, 0, 10, 'down');
    expect(tip).toEqual({ x: 0, y: 0 });
    expect(a.y).toBeLessThan(0);
    expect(b.y).toBeLessThan(0);
    expect(a.x).toBeLessThan(0);
    expect(b.x).toBeGreaterThan(0);
  });
});

describe('chevronPoints: left', () => {
  it('mirrors right: the tip is the leftmost point', () => {
    const [a, tip, b] = chevronPoints(50, 20, 10, 'left');
    expect(tip).toEqual({ x: 50, y: 20 });
    expect(a.x).toBeCloseTo(50 + 10 / Math.SQRT2, 6);
    expect(a.y).toBeCloseTo(20 - 10 / Math.SQRT2, 6);
    expect(b.x).toBeCloseTo(50 + 10 / Math.SQRT2, 6);
    expect(b.y).toBeCloseTo(20 + 10 / Math.SQRT2, 6);
  });
});

describe('platePoints', () => {
  it('cuts all four corners by the same amount (an octagon)', () => {
    expect(platePoints(88, 64, 10)).toEqual([
      { x: 10, y: 0 }, { x: 78, y: 0 }, { x: 88, y: 10 }, { x: 88, y: 54 },
      { x: 78, y: 64 }, { x: 10, y: 64 }, { x: 0, y: 54 }, { x: 0, y: 10 },
    ]);
  });
});

describe('diagonalSegments', () => {
  it('fills a rect with 45 degree hatch lines, each clipped to the rect', () => {
    const segs = diagonalSegments(30, 20, 10);
    expect(segs).toEqual([
      { a: { x: 0, y: 10 }, b: { x: 10, y: 0 } },
      { a: { x: 0, y: 20 }, b: { x: 20, y: 0 } },
      { a: { x: 10, y: 20 }, b: { x: 30, y: 0 } },
      { a: { x: 20, y: 20 }, b: { x: 30, y: 10 } },
    ]);
  });

  it('gives no lines for an empty rect or a pitch of 0', () => {
    expect(diagonalSegments(0, 20, 10)).toEqual([]);
    expect(diagonalSegments(30, 20, 0)).toEqual([]);
  });
});

describe('insetPolygon', () => {
  it('moves every edge of a rectangle inward by the same distance', () => {
    near(insetPolygon([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }], 2), [
      { x: 2, y: 2 }, { x: 98, y: 2 }, { x: 98, y: 48 }, { x: 2, y: 48 },
    ]);
  });

  it('keeps a 45 degree chamfer parallel: the inner cut is c - e(2 - sqrt 2)', () => {
    const inner = insetPolygon(tagPoints(280, 88, 16), 2);
    const cut = 16 - 2 * (2 - Math.SQRT2);
    expect(inner[0].x - 2).toBeCloseTo(cut, 6); // along the top edge, from the inner corner
    expect(inner[0].y).toBeCloseTo(2, 6);
    expect(inner[4].x).toBeCloseTo(2, 6);
    expect(inner[4].y - 2).toBeCloseTo(cut, 6);
  });

  it('takes one distance per edge (the danger button band is wider on the left)', () => {
    // notch edges: top, top-right cut, right, bottom-right cut, bottom, left
    const inner = insetPolygon(notchPoints(248, 64, 12), [2, 2, 2, 2, 2, 10]);
    expect(inner[0]).toEqual({ x: 10, y: 2 });
    expect(inner[5].x).toBeCloseTo(10, 6);
    expect(inner[5].y).toBeCloseTo(62, 6);
    expect(inner[3].x).toBeCloseTo(246, 6);
  });

  it('works whichever way the points wind', () => {
    const cw = insetPolygon([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], 1);
    const ccw = insetPolygon([{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 0 }], 1);
    expect(cw[0]).toEqual({ x: 1, y: 1 });
    expect(ccw[0]).toEqual({ x: 1, y: 1 });
  });
});

describe('clipLeftOf', () => {
  it('keeps the part of a polygon left of x (the danger hold fill)', () => {
    near(clipLeftOf([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }], 40), [
      { x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 50 }, { x: 0, y: 50 },
    ]);
  });

  it('follows the cut corners once the line passes them', () => {
    const out = clipLeftOf(notchPoints(248, 64, 12), 242);
    expect(out.some(p => p.x === 242 && p.y > 0 && p.y < 12)).toBe(true); // on the top-right cut
    expect(Math.max(...out.map(p => p.x))).toBe(242);
  });

  it('returns the whole polygon right of it, nothing left of it', () => {
    expect(clipLeftOf(tagPoints(10, 10, 2), 50)).toHaveLength(5);
    expect(clipLeftOf(tagPoints(10, 10, 2), -1)).toEqual([]);
  });
});

describe('dashSegments', () => {
  it('lays dash, gap, dash along the line and cuts the last dash at the end', () => {
    expect(dashSegments({ x: 0, y: 0 }, { x: 30, y: 0 }, 14, 8)).toEqual([
      { a: { x: 0, y: 0 }, b: { x: 14, y: 0 } },
      { a: { x: 22, y: 0 }, b: { x: 30, y: 0 } },
    ]);
  });

  it('follows a slanted line', () => {
    const segs = dashSegments({ x: 0, y: 0 }, { x: 0, y: -44 }, 14, 8);
    expect(segs).toHaveLength(2);
    expect(segs[1].a.y).toBeCloseTo(-22);
    expect(segs[1].b.y).toBeCloseTo(-36);
  });

  it('is empty for a zero-length line', () => {
    expect(dashSegments({ x: 5, y: 5 }, { x: 5, y: 5 }, 14, 8)).toEqual([]);
  });
});
