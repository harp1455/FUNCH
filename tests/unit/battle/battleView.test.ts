// Vitest: what the battle screen reads off the core state (docs/ui/ui-direction.md §3.8) — the
// enemy intent badge with its predicted damage, the number popups per event, and who dealt the
// most damage (the result screen's centre figure).
import { describe, expect, it } from 'vitest';
import { autoAct } from '../../../src/core/battleAuto';
import { previewDamage, startBattle, type BattleEvent, type BattleState } from '../../../src/core/battle';
import { damageBySource, intentView, popupsOf, sayableTraits, splitHits, wordsOf } from '../../../src/core/battleView';
import { loadBasePack } from '../../../src/core/content';
import { loadTestPack } from '../fixtures/pack';
import { makeRng } from '../../../src/core/rng';
import type { StatBlock } from '../../../src/core/types';

const pack = loadTestPack();
const ally = (defId: string, over: Partial<StatBlock> = {}) => ({ defId, stats: { ...pack.characters[defId].base, ...over } });
/** A battle of kai against a crit-free wolf whose next move is pattern step `step`. */
function wolfAt(step: number): BattleState {
  const s = startBattle([ally('kai')], ['wolf'], pack, makeRng(1));
  const wolf = s.units.find(u => u.uid === 'e0')!;
  wolf.patternStep = step;
  wolf.stats.crit = 0;
  return s;
}

describe('previewDamage', () => {
  it('is the hit without a crit: power x atk - def, at least 1', () => {
    const s = wolfAt(2); // e_smash: 1.5 x 10 - 8 = 7
    expect(previewDamage(s, 'e0', 'a0', 'e_smash', pack)).toBe(7);
    expect(previewDamage(s, 'e0', 'a0', 'e_bite', pack)).toBe(2);
    const slime = startBattle([ally('kai')], ['slime'], pack, makeRng(1));
    expect(previewDamage(slime, 'e0', 'a0', 'e_bite', pack)).toBe(1); // 8 - 8 = 0 -> 1
  });

  it('halves against a guarding target, like the hit itself', () => {
    const s = wolfAt(2);
    s.units[0].guard = true;
    expect(previewDamage(s, 'e0', 'a0', 'e_smash', pack)).toBe(4);
  });

  it('matches the damage the enemy then deals', () => {
    let s = wolfAt(0);
    // The wolf (spd 12) acts before kai (spd 10): its first turn is the next one.
    expect(s.turnQueue[0]).toBe('e0');
    const want = previewDamage(s, 'e0', 'a0', 'e_bite', pack);
    s = autoAct(s, pack, makeRng(1));
    expect(s.log.find(e => e.t === 'damage' && e.src === 'e0')?.amount).toBe(want);
  });
});

describe('intentView', () => {
  it('shows an attack with its target and predicted damage', () => {
    expect(intentView(wolfAt(2), 'e0', pack)).toEqual({
      uid: 'e0', skill: 'e_smash', skillName: pack.skills.e_smash.name, kind: 'attack', targets: ['a0'], damage: 7, all: false, big: false,
    });
  });

  it('marks the attack of an enemy that gathered strength as the big one', () => {
    const s = wolfAt(2);
    s.units.find(u => u.uid === 'e0')!.gathered = true;
    expect(intentView(s, 'e0', pack)).toMatchObject({ kind: 'attack', big: true });
  });

  it('shows a guard on itself with no number', () => {
    const s = startBattle([ally('kai')], ['goblin'], pack, makeRng(1));
    s.units[1].patternStep = 1; // e_brace
    expect(intentView(s, 'e0', pack)).toMatchObject({ kind: 'guard', targets: ['e0'], damage: null });
  });
});

describe('popupsOf', () => {
  it('gives one popup per damage, reflect and heal event, a damage followed by its crit styled as crit', () => {
    const events: BattleEvent[] = [
      { t: 'turn', src: 'a0' },
      { t: 'damage', src: 'a0', dst: 'e0', amount: 10 },
      { t: 'crit', src: 'a0', dst: 'e0' },
      { t: 'defeat', src: 'e0' },
      { t: 'damage', src: 'a0', dst: 'e1', amount: 6 },
      { t: 'reflect', src: 'e1', dst: 'a0', amount: 3 },
      { t: 'heal', src: 'a1', dst: 'a0', amount: 5 },
      { t: 'guard', src: 'a2', dst: 'a2' },
    ];
    expect(popupsOf(events)).toEqual([
      { dst: 'e0', amount: 10, style: 'crit' },
      { dst: 'e1', amount: 6, style: 'normal' },
      { dst: 'a0', amount: 3, style: 'reflect' },
      { dst: 'a0', amount: 5, style: 'heal' },
    ]);
  });
});

describe('popupsOf: weak, eased, countered and empty', () => {
  it('reads what the rules said about each hit, and leaves a heal of 0 out', () => {
    const events: BattleEvent[] = [
      { t: 'damage', src: 'a0', dst: 'e0', amount: 10 },
      { t: 'weak', src: 'a0', dst: 'e0', amount: 2 },
      { t: 'damage', src: 'e0', dst: 'a0', amount: 4 },
      { t: 'block', src: 'e0', dst: 'a0', amount: 1 },
      { t: 'counter', src: 'a0', dst: 'e0', amount: 6 },
      { t: 'heal', src: 'a1', dst: 'a0', amount: 0 },
    ];
    expect(popupsOf(events)).toEqual([
      { dst: 'e0', amount: 10, style: 'normal', weak: true },
      { dst: 'a0', amount: 4, style: 'normal', eased: true },
      { dst: 'e0', amount: 6, style: 'reflect' },
    ]);
  });
});

describe('splitHits', () => {
  it('splits a hit into whole blows that add up to it, never more blows than damage', () => {
    expect(splitHits(35, 3)).toEqual([11, 11, 13]);
    expect(splitHits(2, 5)).toEqual([1, 1]);
    expect(splitHits(7, 1)).toEqual([7]);
  });
});

describe('wordsOf', () => {
  it('says a break, a perfect 막기 and gathered strength in words the player knows', () => {
    const s = wolfAt(0);
    expect(wordsOf([
      { t: 'break', src: 'a0', dst: 'e0' },
      { t: 'block', src: 'e0', dst: 'a0', amount: 2 },
      { t: 'charge', src: 'e0', dst: 'e0' },
      { t: 'damage', src: 'a0', dst: 'e0', amount: 3 },
    ], s.units, pack)).toEqual([
      { uid: 'e0', word: '자세 붕괴!', tone: 'good', big: true },
      { uid: 'a0', word: '완벽한 막기!', tone: 'good', big: true },
      { uid: 'e0', word: '힘을 모은다', tone: 'bad', big: false },
    ]);
  });

  it('names the trait behind a lighter first hit only once he has learned it', () => {
    const base = loadBasePack();
    const word = (perks: object) => wordsOf(
      [{ t: 'resist', src: 'e0', dst: 'a0' }],
      startBattle([{ defId: 'ijun', stats: base.characters.ijun.base, perks }], ['dumbbell'], base, () => 0.5, undefined, { firstHit: 0.3 }).units, base,
    )[0].word;
    expect(word({})).toBe('저항');
    expect(word({ firstHit: 0.8 })).toBe('위빙');
  });

  it('lists as sayable only the traits a resist word can name, not the ones learned after level 6', () => {
    const base = loadBasePack();
    const said = (id: string) => sayableTraits(base, id).map(t => t.name);
    expect(said('taeho')).toEqual(['내화']);
    expect(said('ijun')).toEqual(['위빙']);
    expect(said('mujin')).toEqual(['두꺼운 털가죽']);
    expect(said('giseok')).toEqual(['무게중심']);
    expect(said('doyun')).toEqual([]);
    expect(base.characters.taeho.traits).toHaveLength(7); // the other six are never said in a battle
  });
});

describe('damageBySource', () => {
  it('sums the damage and reflected damage each ally dealt, by character id', () => {
    const s = startBattle([ally('kai'), ally('ren')], ['slime'], pack, makeRng(1));
    const events: BattleEvent[] = [
      { t: 'damage', src: 'a0', dst: 'e0', amount: 10 },
      { t: 'damage', src: 'e0', dst: 'a1', amount: 4 },
      { t: 'reflect', src: 'a1', dst: 'e0', amount: 2 },
      { t: 'damage', src: 'a0', dst: 'e0', amount: 7 },
    ];
    expect(damageBySource(events, s.units)).toEqual({ kai: 17, ren: 2 });
  });
});
