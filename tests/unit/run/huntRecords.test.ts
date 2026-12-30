// Vitest: the hunt records a won run keeps and the affection it brings (통합 할 일 15; spec
// 2026-12-30-hunt-records-design §1): clears, best rounds and medals under the id of the run played,
// lenient reads (core/records.ts), the words the screens show, and the medal helpers (core/grade.ts).
import { describe, expect, it } from 'vitest';
import { loadBasePack } from '../../../src/core/content';
import { MEDAL_ORDER, medalIds, mergeMedals, type RunTally } from '../../../src/core/grade';
import { lostInRow, newProgress, type Progress } from '../../../src/core/progress';
import { huntRecord, recordText } from '../../../src/core/records';
import { makeRng } from '../../../src/core/rng';
import { finishRun, startRun, type RunState } from '../../../src/core/run';
import { defaultTuning, type Tuning } from '../../../src/core/tuning';

const pack = loadBasePack();
const RUN = 'ch1_hunt1';
const PAR = pack.runs[RUN].par!;
const tuning: Tuning = { ...defaultTuning, medalRallies: 3, winAffection: 1, winAffectionMedals: 2 };
const party = ['taeho', 'ijun'];

/** A tally that earns every medal of RUN: nobody fell, `PAR` rounds, enough 전원 협공. */
const allMedals = (over: Partial<RunTally> = {}): RunTally => ({ rounds: PAR, fallen: 0, rallies: 3, breaks: 0, blocks: 0, ...over });

/** RUN finished with `status` after its three battles, counting `tally` (none: a run kept by an older build). */
function finished(status: 'won' | 'lost', tally?: RunTally, runId = RUN): RunState {
  const rs = startRun(runId, party, pack, makeRng(1), tuning);
  return { ...rs, status, fought: 3, offer: [], ...(tally ? { tally } : {}) };
}

/** A new game with `hunts` set. */
const withHunts = (hunts: Progress['hunts']): Progress => ({ ...newProgress(pack), hunts });

describe('finishRun: the hunt record of a won run', () => {
  it('makes the record on the first win: one clear, its rounds as the best, the medals it earned', () => {
    // Arrange: 9 rounds misses 속전속결 (par 8); nobody fell, enough 협공.
    const p = newProgress(pack);

    // Act
    const out = finishRun(finished('won', allMedals({ rounds: PAR + 1 })), p, pack, tuning);

    // Assert
    expect(out.hunts).toEqual({ [RUN]: { lost: 0, clears: 1, best: PAR + 1, medals: ['safe', 'rally'] } });
    expect('hunts' in p).toBe(false);
  });

  it('counts each win, keeps the fewer rounds and gathers the medals in medal order', () => {
    // Arrange
    const p = withHunts({ [RUN]: { lost: 0, clears: 2, best: 7, medals: ['rally'] } });

    // Act
    const slower = finishRun(finished('won', allMedals({ rounds: PAR, rallies: 0 })), p, pack, tuning);
    const faster = finishRun(finished('won', allMedals({ rounds: 5, rallies: 0 })), slower, pack, tuning);

    // Assert
    expect(slower.hunts?.[RUN]).toEqual({ lost: 0, clears: 3, best: 7, medals: ['safe', 'swift', 'rally'] });
    expect(faster.hunts?.[RUN]).toEqual({ lost: 0, clears: 4, best: 5, medals: ['safe', 'swift', 'rally'] });
  });

  it('leaves the best as it was for a win that counted no rounds, and sets none', () => {
    // Arrange
    const had = withHunts({ [RUN]: { clears: 1, best: 9 } });

    // Act
    const kept = finishRun(finished('won'), had, pack, tuning);
    const none = finishRun(finished('won'), newProgress(pack), pack, tuning);

    // Assert
    expect(kept.hunts?.[RUN]).toEqual({ lost: 0, clears: 2, best: 9, medals: [] });
    expect(none.hunts?.[RUN]).toEqual({ lost: 0, clears: 1, medals: [] });
  });

  it('keeps the record under the id of the run played: a rematch has its own', () => {
    // Arrange
    const p = withHunts({ ch1_mujin: { clears: 1, best: 12, medals: ['safe'] } });

    // Act
    const out = finishRun(finished('won', allMedals({ rounds: 13 }), 'ch1_mujin_rematch'), p, pack, tuning);

    // Assert
    expect(out.hunts).toEqual({
      ch1_mujin: { clears: 1, best: 12, medals: ['safe'] },
      ch1_mujin_rematch: { lost: 0, clears: 1, best: 13, medals: ['safe', 'swift', 'rally'] },
    });
  });

  it('writes over a key of the wrong type with a good one, and keeps a later build\'s medal after the known ones', () => {
    // Arrange: a broken save (or a later build's) is read as having none of them.
    const p = withHunts({ [RUN]: { clears: '3', best: -2, medals: ['crown', 'rally', 7, 'rally'] } as never });

    // Act
    const out = finishRun(finished('won', allMedals({ rounds: 10, rallies: 0 })), p, pack, tuning);

    // Assert
    expect(out.hunts?.[RUN]).toEqual({ lost: 0, clears: 1, best: 10, medals: ['safe', 'rally', 'crown'] });
  });

  it('counts only `lost` for a lost run and nothing for one given up before a battle, keeping the rest', () => {
    // Arrange
    const p = withHunts({ [RUN]: { lost: 1, clears: 2, best: 7, medals: ['safe'] } });
    const forfeit = { ...finished('lost'), fought: 0 };

    // Act
    const lost = finishRun(finished('lost', allMedals()), p, pack, tuning);
    const gaveUp = finishRun(forfeit, p, pack, tuning);

    // Assert
    expect(lost.hunts?.[RUN]).toEqual({ lost: 2, clears: 2, best: 7, medals: ['safe'] });
    expect(lostInRow(lost, RUN)).toBe(2);
    expect(gaveUp.hunts).toEqual(p.hunts);
  });
});

describe('finishRun: affection for a won run', () => {
  it('brings every member closer by winAffection, a fallen one too', () => {
    // Arrange: one fell, so 무사 귀환 is missed.
    const p = newProgress(pack);
    const rs = { ...finished('won', allMedals({ fallen: 1 })), partyHp: { ijun: 0 } };

    // Act
    const out = finishRun(rs, p, pack, tuning);

    // Assert
    for (const c of party) expect(out.affection[c], c).toBe((p.affection[c] ?? 0) + 1);
  });

  it('gives winAffectionMedals when the run earned every one of its medals', () => {
    // Arrange
    const p = { ...newProgress(pack), affection: { taeho: 5, ijun: 0 } };

    // Act
    const out = finishRun(finished('won', allMedals()), p, pack, tuning);

    // Assert
    expect(out.affection).toMatchObject({ taeho: 7, ijun: 2 });
  });

  it('counts "every medal" by the run\'s own medals: two for a run with no par', () => {
    // Arrange: without a par 속전속결 is no medal of the run, so more rounds still earn them all.
    const noPar = structuredClone(pack);
    delete noPar.runs[RUN].par;
    const p = newProgress(noPar);

    // Act
    const out = finishRun(finished('won', allMedals({ rounds: 40 })), p, noPar, tuning);

    // Assert
    expect(out.affection.taeho).toBe((p.affection.taeho ?? 0) + 2);
    expect(out.hunts?.[RUN]?.medals).toEqual(['safe', 'rally']);
  });

  it('adds none for a lost run, and none with both settings at 0', () => {
    // Arrange
    const p = newProgress(pack);
    const off = { ...tuning, winAffection: 0, winAffectionMedals: 0 };

    // Act
    const lost = finishRun(finished('lost', allMedals()), p, pack, tuning);
    const won = finishRun(finished('won', allMedals()), p, pack, off);

    // Assert
    expect(lost.affection).toEqual(p.affection);
    expect(won.affection).toEqual(p.affection);
  });

  it('defaults to the config\'s 1 and 2', () => {
    expect([defaultTuning.winAffection, defaultTuning.winAffectionMedals]).toEqual([1, 2]);
  });
});

describe('huntRecord and recordText', () => {
  it('reads nothing from a save with no record, or a record that is no object', () => {
    // Arrange
    const none = { clears: 0, best: null, medals: [] };

    // Act & Assert
    expect(huntRecord(newProgress(pack), RUN)).toEqual(none);
    expect(huntRecord({ hunts: { [RUN]: 3 as never } }, RUN)).toEqual(none);
    expect(huntRecord({ hunts: { [RUN]: [] as never } }, RUN)).toEqual(none);
    expect(huntRecord({ hunts: {} }, 'constructor')).toEqual(none);
  });

  it('takes a key of the wrong type for none, and a medal listed twice once', () => {
    // Arrange
    const p = { hunts: { [RUN]: { clears: 1.5, best: '7', medals: ['safe', 'safe', null, 'swift'] } as never } };

    // Act
    const v = huntRecord(p, RUN);

    // Assert
    expect(v).toEqual({ clears: 0, best: null, medals: ['safe', 'swift'] });
  });

  it('says the wins and, once one counted them, the best rounds; nothing before a win', () => {
    expect(recordText({ clears: 3, best: 9, medals: [] })).toBe('클리어 3회 · 최고 9라운드');
    expect(recordText({ clears: 1, best: null, medals: [] })).toBe('클리어 1회');
    expect(recordText({ clears: 0, best: 5, medals: [] })).toBeNull();
  });
});

describe('medal helpers', () => {
  it('lists a run\'s medals in medal order, 속전속결 only with a par', () => {
    expect(MEDAL_ORDER).toEqual(['safe', 'swift', 'rally']);
    expect(medalIds({ par: 8 })).toEqual(['safe', 'swift', 'rally']);
    expect(medalIds({})).toEqual(['safe', 'rally']);
  });

  it('merges medals each once in medal order, an unknown id after them', () => {
    expect(mergeMedals(['rally'], ['safe'])).toEqual(['safe', 'rally']);
    expect(mergeMedals(['crown', 'swift'], ['swift', 'safe'])).toEqual(['safe', 'swift', 'crown']);
    expect(mergeMedals([], [])).toEqual([]);
  });
});
