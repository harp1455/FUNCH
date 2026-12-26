// Vitest: the pure centring math behind src/ui/layout.ts.
import { describe, expect, it } from 'vitest';
import { NOWHERE, SAFE, centerOf, clipRect, computeViewArea, gridSpan, gridX, isInside, meetClips, pipRow, rowXs, slots } from '../../../src/ui/layout';
import { loadTheme } from '../../../src/ui/theme';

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

describe('slots (doc §3.1 fixed positions)', () => {
  const theme = loadTheme();
  const s = slots(theme);

  it('puts the CTA anchor at (1368, 936, 480, 104), right edge on the 72 margin', () => {
    expect(s.cta).toEqual({ x: 1368, y: 936, w: 480, h: 104 });
    expect(s.cta.x + s.cta.w).toBe(SAFE.w - theme.space[9]);
  });

  it('puts the secondary slot left of the CTA, one gutter apart, centred on the same line', () => {
    expect(s.ctaSecondary).toEqual({ x: 1064, y: 944, w: 280, h: 88 });
    expect(s.ctaSecondary.y + s.ctaSecondary.h / 2).toBe(s.cta.y + s.cta.h / 2);
  });

  it('puts the first resource slot top-right at (1544, 20, 232, 56)', () => {
    expect(s.resource).toEqual({ x: 1544, y: 20, w: 232, h: 56 });
  });

  it('puts the menu plate top-right at (1784, 16, 64, 64), right edge on the 72 margin, clear of the resource slot', () => {
    expect(s.menu).toEqual({ x: 1784, y: 16, w: 64, h: 64 });
    expect(s.menu.x + s.menu.w).toBe(SAFE.w - theme.space[9]);
    expect(s.menu.x).toBeGreaterThan(s.resource.x + s.resource.w);
  });

  it('places the dialogue frame, name plate and text block of doc §3.11', () => {
    expect(s.dialogue).toEqual({ x: 120, y: 756, w: 1680, h: theme.sizes.dialogueHeight });
    expect(s.nameplate).toEqual({ x: 160, y: 716, w: 360, h: 72 });
    expect(s.dialogueText).toEqual({ x: 200, y: 808, w: 1440, h: 170 });
    expect(s.dialogueControls).toEqual({ x: 1288, y: 24, w: 472, h: 56 });
    expect(s.backlog).toEqual({ x: 240, y: 96, w: 1440, h: 888 });
    expect(s.dialogueRule).toEqual({ x: 120, y: 756, w: 520, h: 3 });
    expect(s.nextMark).toEqual({ x: 1740, y: 996, w: 28, h: 28 });
  });

  it('keeps every slot inside the safe area', () => {
    for (const [name, r] of Object.entries(s)) expect(isInside(r), name).toBe(true);
  });
});

describe('isInside / centerOf / gridX', () => {
  it('accepts a rect touching the safe edges and rejects one a pixel over', () => {
    expect(isInside({ x: 0, y: 0, w: 1920, h: 1080 })).toBe(true);
    expect(isInside({ x: -1, y: 0, w: 10, h: 10 })).toBe(false);
    expect(isInside({ x: 1911, y: 0, w: 10, h: 10 })).toBe(false);
    expect(isInside({ x: 0, y: 1071, w: 10, h: 10 })).toBe(false);
  });

  it('finds the centre of a rect', () => {
    expect(centerOf({ x: 1368, y: 936, w: 480, h: 104 })).toEqual({ x: 1608, y: 988 });
  });

  it('starts column i of the 12-column grid at 72 + 150i', () => {
    const theme = loadTheme();
    expect(gridX(theme, 0)).toBe(72);
    expect(gridX(theme, 8)).toBe(1272);
    expect(gridX(theme, 11) + gridSpan(theme, 1)).toBe(1848);
  });
});

describe('rowXs', () => {
  it('centres three, two or one 480-wide augment cards with 72 between them (doc §3.9)', () => {
    expect(rowXs(3, 480, 72, 960)).toEqual([168, 720, 1272]);
    expect(rowXs(2, 480, 72, 960)).toEqual([444, 996]);
    expect(rowXs(1, 480, 72, 960)).toEqual([720]);
  });

  it('is empty for no items', () => {
    expect(rowXs(0, 480, 72, 960)).toEqual([]);
  });
});

describe('pipRow', () => {
  // The lobby goal card's diamonds: radius 8 and 8 between them (theme space[2]).
  const R = 8, GAP = 8;

  it('keeps the size and the gaps while the row fits', () => {
    expect(pipRow(7, 200, R, GAP)).toEqual({ r: 8, step: 24, w: 160 });
  });

  it('closes the gaps first, down to half a radius, and fills the room', () => {
    // Arrange: 9 diamonds need 208 at full gaps and 176 at gaps of 4.
    const row = pipRow(9, 190, R, GAP);

    // Assert: the size kept, the row exactly the room.
    expect(row.r).toBe(8);
    expect(row.w).toBe(190);
    expect(8 * 2 * 9 + 8 * (row.step - 16)).toBeCloseTo(190);
    expect(row.step - 16).toBeGreaterThanOrEqual(4);
  });

  it('shrinks the diamonds and their gaps alike once the gaps are closed', () => {
    // Arrange: chapter 1's thirteen main-path nodes in the room left of the boss (256 at gaps of 4).
    const row = pipRow(13, 179, R, GAP);

    // Assert: the last diamond's right edge is the room's end, the gaps half a radius.
    expect(row.r).toBeCloseTo(8 * 179 / 256);
    expect(row.step).toBeCloseTo(20 * 179 / 256);
    expect(12 * row.step + 2 * row.r).toBeCloseTo(179);
  });

  it('takes no room for no diamond, and one diamond its own width', () => {
    expect(pipRow(0, 100, R, GAP).w).toBe(0);
    expect(pipRow(1, 100, R, GAP)).toEqual({ r: 8, step: 24, w: 16 });
    expect(pipRow(1, 10, R, GAP)).toEqual({ r: 5, step: 12.5, w: 10 });
  });
});

describe('clipRect and meetClips: what of a scrolled grid shows between its covers', () => {
  /** 회상's grid band: from the header cover's edge (y 192) to the bottom band (y 1040). */
  const GRID_BAND = { y: 192, h: 1040 - 192 };

  it('keeps a rect inside the band whole, and any rect whole with no clip', () => {
    const r = { x: 72, y: 300, w: 400, h: 30 };
    expect(clipRect(r, GRID_BAND)).toEqual(r);
    expect(clipRect(r, null)).toEqual(r);
  });

  it('cuts a text the bottom band covers in part to what shows above it', () => {
    // Arrange: a where-line from y 1022 to 1053, 13 px of it under the band at y 1040.
    const r = { x: 124, y: 1022, w: 300, h: 31 };

    // Assert
    expect(clipRect(r, GRID_BAND)).toEqual({ x: 124, y: 1022, w: 300, h: 18 });
  });

  it('cuts a text the header cover covers in part to what shows under it', () => {
    expect(clipRect({ x: 124, y: 180, w: 300, h: 30 }, GRID_BAND)).toEqual({ x: 124, y: 192, w: 300, h: 18 });
  });

  it('drops a text wholly under a cover, and one that only touches its edge', () => {
    expect(clipRect({ x: 124, y: 1061, w: 300, h: 31 }, GRID_BAND)).toBeNull();
    expect(clipRect({ x: 124, y: 1040, w: 300, h: 31 }, GRID_BAND)).toBeNull();
    expect(clipRect({ x: 124, y: 150, w: 300, h: 42 }, GRID_BAND)).toBeNull();
  });

  it('cuts nothing sideways without x and w, so a text past the screen edge stays whole', () => {
    // Arrange: a caption in the fourth column running past x 1920.
    const r = { x: 1492, y: 400, w: 470, h: 28 };

    // Assert: still 1962 wide at its right edge, so the safe-area check sees it.
    expect(clipRect(r, GRID_BAND)).toEqual(r);
    expect(isInside(clipRect(r, GRID_BAND)!)).toBe(false);
  });

  it('cuts sideways too when the clip gives x and w', () => {
    expect(clipRect({ x: 1492, y: 400, w: 470, h: 28 }, { ...GRID_BAND, x: 0, w: 1920 })).toEqual({ x: 1492, y: 400, w: 428, h: 28 });
  });

  it('meets a clip inside another: the band both let through, sides only where one gives them', () => {
    expect(meetClips({ y: 200, h: 800 }, null)).toEqual({ y: 200, h: 800 });
    expect(meetClips({ y: 200, h: 800 }, { y: 0, h: 500 })).toEqual({ y: 200, h: 300 });
    expect(meetClips({ y: 200, h: 800 }, { y: 0, h: 500, x: 100, w: 50 })).toEqual({ y: 200, h: 300, x: 100, w: 50 });
    expect(meetClips({ y: 0, h: 100, x: 0, w: 120 }, { y: 0, h: 100, x: 100, w: 50 })).toEqual({ y: 0, h: 100, x: 100, w: 20 });
  });

  it('is NOWHERE when the two do not meet, and nothing shows in NOWHERE', () => {
    expect(meetClips({ y: 0, h: 100 }, { y: 200, h: 100 })).toBe(NOWHERE);
    expect(meetClips({ y: 0, h: 100, x: 0, w: 10 }, { y: 0, h: 100, x: 20, w: 10 })).toBe(NOWHERE);
    expect(clipRect({ x: 0, y: 0, w: 100, h: 100 }, NOWHERE)).toBeNull();
  });
});
