// Vitest: AUTO and 2× outlive the launch (critique 42, 통합 할 일 10): the settings keep them, a
// hunt of the same launch carries the last run's, and a save's first hunt still opens manual at 1×.
import { describe, expect, it } from 'vitest';
import { loadBasePack } from '../../../src/core/content';
import { newProgress } from '../../../src/core/progress';
import { finishRun, foughtBefore, startRun, type RunState } from '../../../src/core/run';
import { makeRng } from '../../../src/core/rng';
import { battleStart, DEFAULT_SETTINGS, parseSettings } from '../../../src/core/settings';
import { defaultTuning } from '../../../src/core/tuning';

const pack = loadBasePack();
const RUN = 'ch1_hunt1';
/** The base pack's first hunt settled as `status` after `fought` battles. */
const settled = (status: 'won' | 'lost', fought: number) => {
  const rs: RunState = { ...startRun(RUN, ['taeho', 'ijun'], pack, makeRng(1), defaultTuning), status, fought };
  return finishRun(rs, newProgress(pack), pack, defaultTuning);
};

describe('remembered AUTO and 2×', () => {
  it('reads them back from the stored settings and leaves out a broken one', () => {
    // Arrange / Act
    const kept = parseSettings('{"battleAuto":true,"battleFast":false}');
    const broken = parseSettings('{"battleAuto":"yes","battleFast":1}');

    // Assert
    expect(kept).toStrictEqual({ ...DEFAULT_SETTINGS, battleAuto: true, battleFast: false });
    expect(broken).toStrictEqual(DEFAULT_SETTINGS);
    expect(parseSettings(null)).not.toHaveProperty('battleAuto');
  });

  it('a save that has fought a hunt starts the next one as the settings remember', () => {
    expect(battleStart({ battleAuto: true, battleFast: true }, null, true)).toEqual({ auto: true, fast: true });
    expect(battleStart({ battleAuto: false }, null, true)).toEqual({ auto: false, fast: false });
    expect(battleStart({}, null, true)).toEqual({ auto: false, fast: false }); // never pressed
  });

  it('a save\'s first hunt opens manual at 1× whatever the settings remember', () => {
    expect(battleStart({ battleAuto: true, battleFast: true }, null, false)).toEqual({ auto: false, fast: false });
  });

  it('within a launch the last run\'s AUTO and 2× carry over, ahead of the settings', () => {
    expect(battleStart({ battleAuto: false, battleFast: false }, { auto: true, fast: true }, true)).toEqual({ auto: true, fast: true });
    expect(battleStart({ battleAuto: true, battleFast: true }, { auto: false, fast: false }, false)).toEqual({ auto: false, fast: false });
  });
});

describe('foughtBefore', () => {
  it('is false for a new game', () => {
    expect(foughtBefore(newProgress(pack), pack)).toBe(false);
  });

  it('is true once a hunt is won (its quest is done) or lost after a battle (it has a record)', () => {
    expect(foughtBefore(settled('won', 2), pack)).toBe(true);
    expect(foughtBefore(settled('lost', 1), pack)).toBe(true);
  });

  it('stays false when the only hunt was given up before its first battle', () => {
    expect(foughtBefore(settled('lost', 0), pack)).toBe(false);
  });
});
