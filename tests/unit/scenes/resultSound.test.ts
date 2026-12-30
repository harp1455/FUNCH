// Vitest: when the result screen's exp row sounds its level-up (src/scenes/resultSound.ts
// levelUpLatch; 통합 할 일 13 PR 3, spec docs/superpowers/specs/2026-12-30-sound-design.md "### PR 3"
// and "## 시험": 결과 화면 레벨 업 걸쇠). The row's count feeds it the exp gone in on every onUpdate
// frame; only the first crossing into a new level sounds, once per row. Pure: no Phaser. That a skip
// sounds no level-up is the scene's wiring (the finals and onComplete never feed the latch), checked on
// screen in tests/integration/sfxResult.spec.ts.
import { describe, expect, it } from 'vitest';
import { levelUpLatch, type LevelKnobs } from '../../../src/scenes/resultSound';

/**
 * Level knobs for these checks (not config's): level 2 at 60 exp, 3 at 150, 4 at 270, and 5 (the
 * top) at 420.
 */
const KNOBS: LevelKnobs = { levelMax: 5, levelExpBase: 60, levelExpStep: 30 };
/** The exp each level starts at under KNOBS. */
const AT = { 2: 60, 3: 150, 4: 270, 5: 420 } as const;

/** Feeds `gains` to a fresh latch over `before` in order; returns what it answered each time. */
const feed = (before: number, gains: readonly number[]): boolean[] => {
  const crossed = levelUpLatch(before, KNOBS);
  return gains.map(g => crossed(g));
};

describe('levelUpLatch', () => {
  it('sounds once at the first frame past the next level, and not again as the count passes more levels', () => {
    // Arrange: 10 short of level 2; the count passes levels 2, 3 and 4 on its way.
    const before = AT[2] - 10;
    const gains = [0, 3, 9, 10, 11, AT[3] - before, 200, AT[4] - before, 260];

    // Act
    const answers = feed(before, gains);

    // Assert: only the frame that first reaches level 2 (gain 10).
    expect(answers).toEqual([false, false, false, true, false, false, false, false, false]);
  });

  it('sounds once when the first frame it sees is already several levels up (a short count)', () => {
    // Arrange + Act: a count whose first onUpdate is its end value, then repeated end-value frames.
    const answers = feed(0, [AT[4], AT[4], AT[4]]);

    // Assert
    expect(answers).toEqual([true, false, false]);
  });

  it('is silent while the gain stays short of the next level, and at a gain of 0', () => {
    // Arrange + Act
    const short = feed(AT[3], [0, 1, 60, AT[4] - AT[3] - 1]);
    const none = feed(AT[2] - 1, [0, 0, 0]);

    // Assert
    expect(short).toEqual([false, false, false, false]);
    expect(none).toEqual([false, false, false]);
  });

  it('is silent for a member at levelMax, whatever he gains', () => {
    // Arrange + Act: level 5 is the top under KNOBS.
    const answers = feed(AT[5], [0, 1, 500, 10_000]);

    // Assert
    expect(answers).toEqual([false, false, false, false]);
  });

  it('does not sound again when later onUpdate frames repeat the end value after the crossing (the eased count rounds to it)', () => {
    // Arrange: the crossing lands on the count's end value, exactly level 3's start.
    const before = AT[3] - 40;

    // Act: the frames up to the end, then the end value again.
    const answers = feed(before, [0, 20, 39, 40, 40, 40]);

    // Assert
    expect(answers).toEqual([false, false, false, true, false, false]);
  });

  it('keeps one latch per row: one row sounding leaves another row\'s first crossing to sound', () => {
    // Arrange: two members, each 5 short of level 2.
    const a = levelUpLatch(AT[2] - 5, KNOBS), b = levelUpLatch(AT[2] - 5, KNOBS);

    // Act
    const first = [a(5), a(6)];
    const second = [b(4), b(5), b(6)];

    // Assert
    expect(first).toEqual([true, false]);
    expect(second).toEqual([false, true, false]);
  });
});
