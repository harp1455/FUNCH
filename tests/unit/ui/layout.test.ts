// Vitest: the pure centring math behind src/ui/layout.ts.
import { describe, expect, it } from 'vitest';
import { SAFE, computeViewArea } from '../../../src/ui/layout';

describe('computeViewArea', () => {
  it('is the safe area itself at 16:9', () => {
    expect(computeViewArea(1920, 1080)).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
  });

  it('extends evenly left and right on a wider screen', () => {
    const v = computeViewArea(2400, 1080);
    expect(v).toEqual({ x: -240, y: 0, w: 2400, h: 1080 });
    expect(v.x + v.w / 2).toBe(SAFE.x + SAFE.w / 2);
  });

  it('extends evenly above and below on a taller screen', () => {
    const v = computeViewArea(1920, 1440);
    expect(v).toEqual({ x: 0, y: -180, w: 1920, h: 1440 });
    expect(v.y + v.h / 2).toBe(SAFE.y + SAFE.h / 2);
  });
});
