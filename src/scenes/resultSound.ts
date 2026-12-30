// The result screen's level-up sound (통합 할 일 13 PR 3; spec docs/superpowers/specs/2026-12-30-sound-design.md
// "### PR 3", rule 12): an exp row's count sounds result.levelup the first time the member's level
// passes the one he came with, once however many levels the count passes, and never from the end
// state a skip (ResultScene finals) or the count's onComplete draws. Pure: no Phaser, so it is
// unit-tested in Node (tests/unit/scenes/resultSound.test.ts).
import { levelView } from '../core/growth';
import type { Tuning } from '../core/tuning';

/** The level knobs levelView reads (config levelMax, levelExpBase, levelExpStep). */
export type LevelKnobs = Pick<Tuning, 'levelMax' | 'levelExpBase' | 'levelExpStep'>;

/**
 * A latch for one exp row: the returned `crossed(gained)` is true the first time `before + gained`
 * exp gives a higher level than `before` did, and false before and ever after (a member at
 * levelMax never crosses). The row's count calls it from its tween's onUpdate only.
 * @example const up = levelUpLatch(before, ctx.tuning); // then, on each count frame:
 * if (up(Math.round(c.n))) soundCue(this, 'result.levelup');
 */
export function levelUpLatch(before: number, knobs: LevelKnobs): (gained: number) => boolean {
  const first = levelView(before, knobs).level;
  let sounded = false;
  return (gained: number): boolean => {
    if (sounded || levelView(before + gained, knobs).level <= first) return false;
    sounded = true;
    return true;
  };
}
