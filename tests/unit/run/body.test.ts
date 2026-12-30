// Vitest: whose body a run's augments change (통합 할 일 12; spec 2026-12-30-augment-body-design):
// the first card settles the companion (the party's first unless another was chosen), the choice
// can change only before it, the effects stay the whole party's, each augment leaves
// tuning.augmentHeat 히트 on that companion when the run is settled, and the save keeps the choice.
import { describe, expect, it } from 'vitest';
import config from '../../../data/config.json';
import { fatigueOf } from '../../../src/core/care';
import { loadBasePack } from '../../../src/core/content';
import { newProgress, type Progress } from '../../../src/core/progress';
import { makeRng } from '../../../src/core/rng';
import {
  alliesFor, bodyHeat, bodyOwner, chooseBody, finishRun, foughtBattle, onBattleEnd, pickAugment, rerollOffer, startRun, type RunState,
} from '../../../src/core/run';
import { savedRun, withRun } from '../../../src/core/runSave';
import { effectiveStats } from '../../../src/core/stats';
import { defaultTuning, tuningFrom } from '../../../src/core/tuning';

const pack = loadBasePack();
const T = { ...defaultTuning, augmentRerolls: 1 };
const PARTY = ['taeho', 'ijun'];
/** The base pack's first hunt at its opening pick (no card taken yet). */
const opening = (): RunState => startRun('ch1_hunt1', PARTY, pack, makeRng(1), T);
/** A finished run of `over` (by default won after three battles, three augments on 이준's body). */
const finished = (over: Partial<RunState> = {}): RunState => ({
  ...opening(), offer: [], augments: ['arm_up', 'chest_up', 'calf_up'], bodyOf: 'ijun', status: 'won', fought: 3,
  fatigue: { taeho: 24, ijun: 20 }, ...over,
});
/** A new game with 히트 `fatigue` already on the companions. */
const withHeat = (fatigue: Record<string, number>): Progress => ({ ...newProgress(pack), fatigue });

describe('whose body the augments change', () => {
  it('the first card settles the party\'s first member unless another was chosen', () => {
    // Arrange
    const rs = opening();

    // Act
    const plain = pickAugment(rs, rs.offer[0], pack);
    const chosen = chooseBody(rs, 'ijun');

    // Assert
    expect(rs).not.toHaveProperty('bodyOf');
    expect(bodyOwner(rs)).toBe('taeho');
    expect(plain.bodyOf).toBe('taeho');
    expect(chosen.bodyOf).toBe('ijun');
    expect(bodyOwner(chosen)).toBe('ijun');
    expect(pickAugment(chosen, chosen.offer[0], pack).bodyOf).toBe('ijun');
  });

  it('cannot change after the first card, and a later card keeps it', () => {
    // Arrange: 이준 chosen and the first card taken, then the first battle won (the next pick).
    const first = pickAugment(chooseBody(opening(), 'ijun'), opening().offer[0], pack);
    const next = onBattleEnd(foughtBattle(first, {}), 'win', { taeho: 50, ijun: 50 }, pack, makeRng(2), undefined, T);

    // Act
    const tried = chooseBody(next, 'taeho');
    const second = pickAugment(next, next.offer[0], pack);

    // Assert
    expect(next.status).toBe('pick');
    expect(tried).toBe(next);
    expect(bodyOwner(next)).toBe('ijun');
    expect(second.bodyOf).toBe('ijun');
    expect(second.augments).toHaveLength(2);
  });

  it('takes only a party member, and only at a pick', () => {
    const rs = opening();
    expect(chooseBody(rs, 'mujin')).toBe(rs);
    expect(chooseBody(rs, 'nobody')).toBe(rs);
    const between: RunState = { ...rs, offer: [], status: 'battle' };
    expect(chooseBody(between, 'ijun')).toBe(between);
  });

  it('dealing the cards again keeps the choice', () => {
    const rs = rerollOffer(chooseBody(opening(), 'ijun'), pack, makeRng(3), T);
    expect(rs.bodyOf).toBe('ijun');
    expect(bodyOwner(rs)).toBe('ijun');
  });

  it('a choice that is not in the party falls back to the first member', () => {
    const rs: RunState = { ...opening(), bodyOf: 'mujin' };
    expect(bodyOwner(rs)).toBe('taeho');
    expect(pickAugment(rs, rs.offer[0], pack).bodyOf).toBe('taeho');
  });

  it('a run kept by an older build, past its first card with no body, stays without one', () => {
    const rs: RunState = { ...opening(), augments: ['arm_up'], offer: ['chest_up'], status: 'pick' };
    expect(bodyOwner(rs)).toBeNull();
    expect(chooseBody(rs, 'ijun')).toBe(rs);
    expect(pickAugment(rs, 'chest_up', pack)).not.toHaveProperty('bodyOf');
  });

  it('the effects still reach the whole party', () => {
    // Arrange
    const rs = pickAugment({ ...chooseBody(opening(), 'ijun'), offer: ['arm_up'] }, 'arm_up', pack);
    const p = newProgress(pack);

    // Act
    const allies = alliesFor(rs, p, pack, T);

    // Assert
    expect(allies.map((a) => a.defId)).toEqual(PARTY);
    for (const a of allies) expect(a.stats.atk).toBe(effectiveStats(a.defId, p, pack, {}, T).atk + 2);
  });
});

describe('the 히트 the body change leaves', () => {
  it('each augment puts tuning.augmentHeat on that companion when a won run is settled', () => {
    // Act
    const out = finishRun(finished(), newProgress(pack), pack, T);

    // Assert
    expect(T.augmentHeat).toBe(3);
    expect(bodyHeat(finished(), T)).toEqual({ ijun: 9 });
    expect(fatigueOf(out, 'taeho')).toBe(24);
    expect(fatigueOf(out, 'ijun')).toBe(29);
  });

  it('a run lost after a battle puts it too, one given up before its first battle none', () => {
    const lost = finishRun(finished({ status: 'lost', fought: 1, augments: ['arm_up', 'chest_up'] }), newProgress(pack), pack, T);
    expect(fatigueOf(lost, 'ijun')).toBe(26);
    const forfeit = finishRun(finished({ status: 'lost', fought: 0, augments: ['arm_up'], fatigue: {} }), newProgress(pack), pack, T);
    expect(forfeit.fatigue).toEqual(newProgress(pack).fatigue);
  });

  it('augmentHeat 0 adds nothing', () => {
    const off = { ...T, augmentHeat: 0 };
    expect(bodyHeat(finished(), off)).toEqual({});
    expect(fatigueOf(finishRun(finished(), newProgress(pack), pack, off), 'ijun')).toBe(20);
  });

  it('stops at overheatAt', () => {
    const out = finishRun(finished({ fatigue: {} }), withHeat({ ijun: 95 }), pack, T);
    expect(fatigueOf(out, 'ijun')).toBe(T.overheatAt);
  });

  it('a run with no body or no augment puts none', () => {
    const { bodyOf: _gone, ...noBody } = finished();
    expect(bodyHeat(noBody, T)).toEqual({});
    expect(fatigueOf(finishRun(noBody, newProgress(pack), pack, T), 'ijun')).toBe(20);
    expect(bodyHeat(finished({ augments: [] }), T)).toEqual({});
    expect(bodyHeat(finished({ bodyOf: 'mujin' }), T)).toEqual({});
  });

  it('reads augmentHeat from the config', () => {
    expect(defaultTuning.augmentHeat).toBe(config.augmentHeat.value);
    expect(config.augmentHeat.min).toBe(0);
    expect(tuningFrom({ ...config, augmentHeat: { ...config.augmentHeat, value: 5 } }).augmentHeat).toBe(5);
  });
});

describe('the choice in the save', () => {
  it('loads back with the run, chosen before the first card or settled by it', () => {
    for (const rs of [chooseBody(opening(), 'ijun'), pickAugment(chooseBody(opening(), 'ijun'), opening().offer[0], pack)]) {
      const run = { rs, auto: false, fast: false, dealt: {} };
      expect(savedRun(withRun(newProgress(pack), run), pack, T)).toStrictEqual(run);
    }
  });

  it('leaves out a body that is not a party member or not a name, and keeps the run', () => {
    for (const bodyOf of ['mujin', 'nobody', 5, null]) {
      const rs = { ...pickAugment(opening(), opening().offer[0], pack), bodyOf };
      const got = savedRun(withRun(newProgress(pack), { rs: rs as RunState, auto: false, fast: false, dealt: {} }), pack, T);
      expect(got, String(bodyOf)).not.toBeNull();
      expect(got!.rs, String(bodyOf)).not.toHaveProperty('bodyOf');
    }
  });
});
