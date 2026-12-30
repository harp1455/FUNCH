// Vitest: 소탕 (통합 할 일 15의 2; spec 2026-12-30-sweep-design): when a hunt can be swept, what a
// sweep pays and settles (core/sweep.ts, core/run.ts finishRun), and a sweep the save kept.
import { describe, expect, it } from 'vitest';
import { loadBasePack } from '../../../src/core/content';
import { newProgress, type Progress } from '../../../src/core/progress';
import { finishRun } from '../../../src/core/run';
import { savedRun, withRun } from '../../../src/core/runSave';
import { canSweep, sweepMedals, sweepPay, sweepRun } from '../../../src/core/sweep';
import { defaultTuning, type Tuning } from '../../../src/core/tuning';
import type { ContentPack } from '../../../src/core/types';

const pack = loadBasePack();
const RUN = 'ch1_hunt1';
const tuning: Tuning = { ...defaultTuning, fatigueBattle: 8, overheatAt: 100, careMax: 3, winAffection: 1, winAffectionMedals: 2 };
const party = ['taeho', 'ijun'];
const ALL = ['safe', 'swift', 'rally'];

/** A new game whose hunt RUN has the record `rec`, with `over` on top. */
const withRecord = (rec: NonNullable<Progress['hunts']>[string], over: Partial<Progress> = {}): Progress =>
  ({ ...newProgress(pack), hunts: { [RUN]: rec }, ...over });

/** The base pack with RUN's par taken out: it has no 속전속결. */
function noPar(): ContentPack {
  const runs = structuredClone(pack.runs);
  delete runs[RUN].par;
  return { ...pack, runs };
}

describe('canSweep: a hunt opens to 소탕 once its record holds every medal', () => {
  it('stays shut for a hunt never won and for one missing a medal', () => {
    // Arrange
    const none = newProgress(pack), two = withRecord({ lost: 0, clears: 4, medals: ['safe', 'rally'] });

    // Act + Assert
    expect(canSweep(none, pack, RUN)).toBe(false);
    expect(canSweep(two, pack, RUN)).toBe(false);
    expect(sweepMedals(two, pack, RUN)).toEqual([{ id: 'safe', has: true }, { id: 'swift', has: false }, { id: 'rally', has: true }]);
  });

  it('opens with all three medals, earned in one run or over several', () => {
    // Arrange
    const p = withRecord({ lost: 0, clears: 3, medals: ['rally', 'safe', 'swift'] });

    // Act + Assert
    expect(canSweep(p, pack, RUN)).toBe(true);
  });

  it('asks only 무사 귀환 and 총공세 of a hunt with no par', () => {
    // Arrange
    const p = withRecord({ clears: 1, medals: ['safe', 'rally'] });

    // Act + Assert
    expect(canSweep(p, noPar(), RUN)).toBe(true);
    expect(sweepMedals(p, noPar(), RUN).map((m) => m.id)).toEqual(['safe', 'rally']);
  });

  it('stays shut for a run the pack does not have, and reads the record of the run asked only', () => {
    // Arrange: the rematch has its own record (a rematch is its own hunt).
    const p = withRecord({ medals: ALL });

    // Act + Assert
    expect(canSweep(p, pack, 'nowhere')).toBe(false);
    expect(canSweep(p, pack, 'ch1_mujin_rematch')).toBe(false);
  });
});

describe('sweepPay and sweepRun: a run won without its battles', () => {
  it('pays the run exp, its base currency and battles x fatigueBattle 히트', () => {
    // Act
    const pay = sweepPay(pack, RUN, tuning);

    // Assert: ch1_hunt1 has 3 battles, exp 60, currency 100.
    expect(pay).toEqual({ exp: pack.runs[RUN].rewards.exp, currency: pack.runs[RUN].rewards.currency, heat: 3 * 8 });
  });

  it('is already won at its last battle with every battle fought, no augment, no tally and the 히트 on each member', () => {
    // Act
    const rs = sweepRun(RUN, party, pack, tuning);

    // Assert
    expect(rs).toEqual({
      runId: RUN, index: 2, augments: [], mods: {}, offer: [], party, partyHp: {}, partyUlt: {},
      fatigue: { taeho: 24, ijun: 24 }, fought: 3, sweep: true, status: 'won',
    });
    expect(rs.party).not.toBe(party);
  });

  it('refuses an unknown run or character and a party of no one or too many', () => {
    // Act + Assert
    expect(() => sweepRun('nowhere', party, pack, tuning)).toThrow('unknown run');
    expect(() => sweepRun(RUN, ['nobody'], pack, tuning)).toThrow('unknown character');
    expect(() => sweepRun(RUN, [], pack, tuning)).toThrow('party must be');
    expect(() => sweepRun(RUN, ['taeho', 'ijun', 'mujin'], pack, { ...tuning, partyMax: 2 })).toThrow('party must be');
    expect(() => sweepPay(pack, 'nowhere', tuning)).toThrow('unknown run');
  });
});

describe('finishRun: a sweep settles as a win without affection or care', () => {
  it('pays the exp and the base currency and counts a clear, keeping the best and the medals', () => {
    // Arrange
    const p = withRecord({ lost: 0, clears: 3, best: 7, medals: ALL }, { currency: 10, careLeft: 1 });

    // Act
    const out = finishRun(sweepRun(RUN, party, pack, tuning), p, pack, tuning);

    // Assert
    expect(out.exp).toEqual({ ...p.exp, taeho: (p.exp.taeho ?? 0) + 60, ijun: (p.exp.ijun ?? 0) + 60 });
    expect(out.currency).toBe(10 + 100);
    expect(out.hunts?.[RUN]).toEqual({ lost: 0, clears: 4, best: 7, medals: ALL });
  });

  it('adds no affection and leaves the 케어 기회 as they were, unlike a won run', () => {
    // Arrange
    const p = withRecord({ clears: 3, medals: ALL }, { careLeft: 1, affection: { taeho: 5 } });

    // Act
    const out = finishRun(sweepRun(RUN, party, pack, tuning), p, pack, tuning);
    const played = finishRun({ ...sweepRun(RUN, party, pack, tuning), sweep: undefined }, p, pack, tuning);

    // Assert
    expect(out.affection).toEqual({ taeho: 5 });
    expect(out.careLeft).toBe(1);
    expect(played.affection).toEqual({ taeho: 6, ijun: 1 });
    expect(played.careLeft).toBe(tuning.careMax);
  });

  it('leaves its 히트 on each member up to the overheat cap', () => {
    // Arrange
    const p = withRecord({ clears: 1, medals: ALL }, { fatigue: { taeho: 90, ijun: 10 } });

    // Act
    const out = finishRun(sweepRun(RUN, party, pack, tuning), p, pack, tuning);

    // Assert
    expect(out.fatigue).toEqual({ taeho: 100, ijun: 34 });
  });

  it('takes the kept run out of the save, as any settled run', () => {
    // Arrange
    const rs = sweepRun(RUN, party, pack, tuning);
    const p = withRun(withRecord({ medals: ALL }), { rs, auto: false, fast: false, dealt: {} });

    // Act
    const out = finishRun(rs, p, pack, tuning);

    // Assert
    expect('run' in out).toBe(false);
  });
});

describe('savedRun: a sweep the save kept', () => {
  it('keeps the sweep mark, so a sweep settled after a relaunch still pays no affection or care', () => {
    // Arrange
    const rs = sweepRun(RUN, party, pack, tuning);
    const p = withRun(withRecord({ medals: ALL }, { careLeft: 0 }), { rs, auto: false, fast: false, dealt: {} });

    // Act
    const saved = savedRun(p, pack, tuning);
    const out = finishRun(saved!.rs, p, pack, tuning);

    // Assert
    expect(saved?.rs).toEqual(rs);
    expect(out.careLeft).toBe(0);
    expect(out.affection).toEqual(p.affection);
  });

  it('drops a sweep mark of the wrong kind: the run is then one that was played', () => {
    // Arrange
    const rs = { ...sweepRun(RUN, party, pack, tuning), sweep: 'yes' as unknown as true };
    const p = withRun(newProgress(pack), { rs, auto: false, fast: false, dealt: {} });

    // Act
    const saved = savedRun(p, pack, tuning);

    // Assert
    expect(saved).not.toBeNull();
    expect('sweep' in saved!.rs).toBe(false);
  });
});
