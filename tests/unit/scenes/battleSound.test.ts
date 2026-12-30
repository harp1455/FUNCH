// Vitest: which effect each battle moment sounds (src/scenes/battleSound.ts; 통합 할 일 13 PR 3,
// spec docs/superpowers/specs/2026-12-30-sound-design.md rule 12): a landed blow by its kind, in the
// spec's order (perfect block, block, finish, crit, weak, rush, normal), 전원 협공's blows, the bands
// and the end of a 막기 ring. Pure: no Phaser.
import { describe, expect, it } from 'vitest';
import { SFX_KEYS, SOUND_TABLE } from '../../../src/core/sound';
import { BAND_CUES, hitCue, rallyCue, ringEndCue } from '../../../src/scenes/battleSound';

describe('hitCue', () => {
  it('sounds a plain blow, and a blow struck back at the attacker, as the plain hit', () => {
    expect(hitCue({})).toBe('battle.hit.normal');
    expect(hitCue({ block: null, finish: false, crit: false, weak: false, rush: false })).toBe('battle.hit.normal');
  });

  it('sounds each kind alone as its own effect', () => {
    expect(hitCue({ block: 'perfect' })).toBe('battle.hit.perfect');
    expect(hitCue({ block: 'good' })).toBe('battle.hit.block');
    expect(hitCue({ finish: true })).toBe('battle.hit.finish');
    expect(hitCue({ crit: true })).toBe('battle.hit.crit');
    expect(hitCue({ weak: true })).toBe('battle.hit.weak');
    expect(hitCue({ rush: true })).toBe('battle.hit.rush');
  });

  it('picks the first that fits in the spec\'s order when a blow is several kinds at once', () => {
    // Arrange: each step drops the kind that should have won the step before.
    const all = { block: 'perfect', finish: true, crit: true, weak: true, rush: true } as const;

    // Act + Assert
    expect(hitCue(all)).toBe('battle.hit.perfect');
    expect(hitCue({ ...all, block: 'good' })).toBe('battle.hit.block');
    expect(hitCue({ ...all, block: null })).toBe('battle.hit.finish');
    expect(hitCue({ ...all, block: null, finish: false })).toBe('battle.hit.crit');
    expect(hitCue({ ...all, block: null, finish: false, crit: false })).toBe('battle.hit.weak');
    expect(hitCue({ ...all, block: null, finish: false, crit: false, weak: false })).toBe('battle.hit.rush');
  });
});

describe('rallyCue', () => {
  it('finishes on the last blow, whatever lane it comes from', () => {
    expect(rallyCue(true, 0)).toBe('battle.hit.finish');
    expect(rallyCue(true, 1)).toBe('battle.hit.finish');
  });

  it('sounds the odd lanes\' blows as rushes and the even lanes\' as plain hits, never as crits', () => {
    expect([0, 1, 2, 3, 4].map(lane => rallyCue(false, lane))).toEqual([
      'battle.hit.normal', 'battle.hit.rush', 'battle.hit.normal', 'battle.hit.rush', 'battle.hit.normal',
    ]);
  });
});

describe('ringEndCue', () => {
  it('sounds the miss only when the ring ends as a miss', () => {
    expect(ringEndCue('miss')).toBe('battle.ring.miss');
    expect(ringEndCue('good')).toBeNull();
    expect(ringEndCue('perfect')).toBeNull();
  });
});

describe('BAND_CUES', () => {
  it('gives each of the battle\'s five bands its effect', () => {
    expect(BAND_CUES).toEqual({
      '전투 개시': 'battle.start', '적의 차례': 'battle.turn.enemy', '아군의 차례': 'battle.turn.ally', '승리': 'battle.win', '패배': 'battle.lose',
    });
  });

  it('names only moments the sound table names (data/sounds.json)', () => {
    for (const key of Object.values(BAND_CUES)) {
      expect(SFX_KEYS).toContain(key);
      expect(SOUND_TABLE.sfx[key]).toBeTruthy();
    }
  });
});
