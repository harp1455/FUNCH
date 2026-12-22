// Vitest: what a run builds up (spec 2026-12-22-battle-break §4, §7): perks and set bonuses from its
// augments, weighted deals and the reroll, the opening pick, the rest between battles, medals.
import { describe, expect, it } from 'vitest';
import { loadBasePack } from '../../../src/core/content';
import { addTally, battleTally, currencyWithMedals, medalGoals, medalsOf } from '../../../src/core/grade';
import { effectRows } from '../../../src/core/labels';
import { perksOf, setViews, stepsReached } from '../../../src/core/perks';
import { newProgress } from '../../../src/core/progress';
import { makeRng } from '../../../src/core/rng';
import { alliesFor, offerAugments, pickAugment, rerollOffer, rerollsLeft, restBetween, startRun, type RunState } from '../../../src/core/run';
import { effectiveStats } from '../../../src/core/stats';
import { defaultTuning } from '../../../src/core/tuning';

const pack = loadBasePack();
const tuning = { ...defaultTuning, augmentRerolls: 1, restRatio: 0.1, reviveRatio: 0.25, medalBonus: 0.2, medalRallies: 3 };
const run = (over: Partial<RunState> = {}): RunState => ({ ...startRun('ch1_hunt1', ['taeho', 'ijun'], pack, makeRng(1), tuning), ...over });

describe('perks and sets', () => {
  it('adds up the augments\' perks and every set step reached', () => {
    expect(perksOf([], pack)).toEqual({});
    expect(perksOf(['shoulder_up'], pack)).toEqual({ strikeDmg: 0.25 });
    expect(perksOf(['shoulder_up', 'arm_up'], pack).strikeDmg).toBeCloseTo(0.55);
    expect(perksOf(['shoulder_up', 'arm_up', 'back_up'], pack)).toMatchObject({ breaks: 1 });
  });

  it('shows the sets held and what the next card would switch on', () => {
    expect(setViews(['shoulder_up', 'arm_up', 'thigh_up'], pack).map((s) => [s.name, s.have, s.steps.map((x) => x.on)])).toEqual([
      ['상체', 2, [true, false]], ['하체', 1, [false, false]],
    ]);
    expect(stepsReached(['shoulder_up'], 'arm_up', pack)).toEqual([{ name: '상체', at: 2, text: '강타 피해 +30%' }]);
    expect(stepsReached([], 'arm_up', pack)).toEqual([]);
    // the hub lists the sets still empty too, last
    const all = setViews(['arm_up'], pack, true);
    expect(all).toHaveLength(4);
    expect(all.map((s) => s.have)).toEqual([1, 0, 0, 0]);
  });

  it('writes an augment as rows, stats first, each with its amount', () => {
    expect(effectRows({ mods: { hp: 8 }, perks: { gripDmg: 0.25 } })).toEqual([{ label: '최대 체력', value: '+8' }, { label: '제압 피해', value: '+25%' }]);
    for (const a of Object.values(pack.augments)) {
      const rows = effectRows(a);
      expect(rows.length, a.id).toBeGreaterThan(0);
      for (const r of rows) expect(`${r.label}${r.value}`, a.id).not.toMatch(/undefined|NaN/);
    }
  });
});

describe('deals', () => {
  it('a run with openingPick starts by offering augments', () => {
    const rs = run();
    expect(rs).toMatchObject({ status: 'pick', index: 0 });
    expect(rs.offer).toHaveLength(3);
    expect(pickAugment(rs, rs.offer[0], pack)).toMatchObject({ status: 'battle', index: 0 });
  });

  it('leaves out, before the last battle, an augment that only betters the rest between battles', () => {
    const last = pack.runs.ch1_hunt1.battles.length - 1, all = Object.keys(pack.augments).length;
    const wide = { ...pack, runs: { ...pack.runs, ch1_hunt1: { ...pack.runs.ch1_hunt1, augmentChoices: all } } };
    const dealt = (index: number) => offerAugments(run({ status: 'battle', index }), wide, makeRng(1), tuning).offer;
    expect(dealt(last - 1)).toContain('breath_up');
    expect(dealt(last)).toHaveLength(all - 1);
    expect(dealt(last)).not.toContain('breath_up');
  });

  it('deals the rarer ones less often, and never a card twice in an offer', () => {
    const seen = { common: 0, rare: 0, epic: 0 };
    const rng = makeRng(3);
    for (let i = 0; i < 400; i++) {
      const { offer } = offerAugments(run({ status: 'battle' }), pack, rng, tuning);
      expect(new Set(offer).size).toBe(3);
      for (const id of offer) seen[pack.augments[id].rarity] += 1;
    }
    expect(seen.common).toBeGreaterThan(seen.rare);
    expect(seen.rare).toBeGreaterThan(seen.epic);
    expect(seen.epic).toBeGreaterThan(0);
  });

  it('rerolls once, into other cards', () => {
    const rs = run();
    expect(rerollsLeft(rs, tuning)).toBe(1);
    const next = rerollOffer(rs, pack, makeRng(2), tuning);
    expect(next.offer).toHaveLength(3);
    expect(next.offer.some((id) => rs.offer.includes(id))).toBe(false);
    expect(rerollsLeft(next, tuning)).toBe(0);
    expect(() => rerollOffer(next, pack, makeRng(2), tuning)).toThrow('no reroll left');
  });
});

describe('rest between battles', () => {
  it('gives everyone a share back and stands the fallen up; a finished run stays as it is', () => {
    const p = newProgress(pack);
    const max = effectiveStats('taeho', p, pack).hp;
    const rs = run({ status: 'battle', index: 1, partyHp: { taeho: 50, ijun: 0 } });
    expect(restBetween(rs, p, pack, tuning).partyHp).toEqual({ taeho: 50 + Math.round(max * 0.1), ijun: Math.round(90 * 0.25) });
    expect(restBetween({ ...rs, augments: ['breath_up'] }, p, pack, tuning).partyHp.taeho).toBe(50 + Math.round(max * 0.2));
    expect(restBetween({ ...rs, partyHp: { taeho: max } }, p, pack, tuning).partyHp).toEqual({ taeho: max, ijun: 90 });
    expect(restBetween({ ...rs, status: 'won' }, p, pack, tuning).partyHp).toEqual({ taeho: 50, ijun: 0 });
  });

  it('allies go in with what they have learned', () => {
    const p = newProgress(pack);
    p.exp.taeho = 60;
    expect(alliesFor(run(), p, pack, tuning)[0]).toMatchObject({ defId: 'taeho', resist: { fire: 0.6 }, skills: pack.characters.taeho.skills });
  });
});

describe('medals', () => {
  const tally = { rounds: 8, fallen: 0, rallies: 3, breaks: 3, blocks: 1 };
  it('are earned by a won run only, and pay more currency', () => {
    const won = run({ status: 'won', tally });
    expect(medalsOf(won, pack, tuning).map((m) => m.earned)).toEqual([true, true, true]);
    expect(currencyWithMedals(won, pack, tuning)).toBe(160);
    expect(medalsOf({ ...won, tally: { ...tally, rounds: 9, fallen: 1, rallies: 2 } }, pack, tuning).some((m) => m.earned)).toBe(false);
    expect(medalsOf({ ...won, status: 'lost' }, pack, tuning).some((m) => m.earned)).toBe(false);
  });

  it('read as goals between battles: open, met, or out of reach', () => {
    const par = pack.runs.ch1_hunt1.par!, goals = (over: object) => medalGoals(run({ tally: { ...tally, ...over } }), pack, tuning).map((g) => g.state);
    expect(medalGoals(run(), pack, tuning).map((g) => [g.note, g.state])).toEqual([['모두 무사', 'open'], [`0 / ${par}라운드`, 'open'], ['협공 0 / 3', 'open']]);
    expect(goals({ rounds: par, fallen: 0, rallies: 3 })).toEqual(['open', 'open', 'met']);
    expect(goals({ rounds: par + 1, fallen: 1, rallies: 2 })).toEqual(['missed', 'missed', 'open']);
  });

  it('count a battle from its log, and add up', () => {
    const s = { round: 3, units: [{ uid: 'a0', side: 'ally' }, { uid: 'e0', side: 'enemy' }], log: [{ t: 'defeat', src: 'a0' }, { t: 'defeat', src: 'e0' }, { t: 'rally', src: 'a0' }, { t: 'break', src: 'a0', dst: 'e0' }] };
    const one = battleTally(s as unknown as Parameters<typeof battleTally>[0]);
    expect(one).toEqual({ rounds: 3, fallen: 1, rallies: 1, breaks: 1, blocks: 0 });
    expect(addTally(one, one)).toEqual({ rounds: 6, fallen: 2, rallies: 2, breaks: 2, blocks: 0 });
  });
});
