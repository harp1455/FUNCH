// Which effect each battle moment sounds (통합 할 일 13 PR 3, spec
// docs/superpowers/specs/2026-12-30-sound-design.md rule 12 and its PR 3 table): a band by its text,
// a landed blow by its kind, a 막기 ring by how it ended. BattleScene and its parts (CutIn, RallyCut,
// BlockRing) ask through ui/soundCue.ts with the key these give; data/sounds.json names the file.
// Pure (types only from elsewhere), so Vitest loads it.
import type { Block } from '../core/battle';
import type { SfxKey } from '../core/sound';
import type { CueHandle } from '../ui/soundCue';

/**
 * How a battle part asks for a moment's effect: the scene's own way (BattleScene, which sounds
 * nothing once the battle is leaving), returning the started effect or null.
 */
export type BattleCue = (key: SfxKey) => CueHandle | null;

/** The band texts the battle shows (battleFx banner), each with its effect. */
export const BAND_CUES = {
  '전투 개시': 'battle.start',
  '적의 차례': 'battle.turn.enemy',
  '아군의 차례': 'battle.turn.ally',
  '승리': 'battle.win',
  '패배': 'battle.lose',
} as const satisfies Record<string, SfxKey>;

/**
 * What a landed blow was, for its sound. A blow struck back at the attacker (반격, 되받아치기) is
 * given none of these: it sounds as a plain hit.
 */
export type BlowKind = {
  /** How a 막기 met it: 'perfect', 'good', or none (a missed ring makes no block). */
  block?: Exclude<Block, 'miss'> | null;
  /** The ultimate's finishing blow (its last on each target), or the last blow of 전원 협공. */
  finish?: boolean;
  /** A critical hit. */
  crit?: boolean;
  /** It took 자세 (a weakness struck, or pierce). */
  weak?: boolean;
  /** A rush-type skill's blow (연타), or a blow from one of 전원 협공's odd lanes. */
  rush?: boolean;
};

/**
 * The effect of a landed blow: the first that fits of a perfect block, a block, the finishing
 * blow, a crit, a weak hit, a rush, and else the plain hit.
 * @example hitCue({ crit: true, weak: true }) // 'battle.hit.crit'
 */
export function hitCue(b: BlowKind): SfxKey {
  if (b.block === 'perfect') return 'battle.hit.perfect';
  if (b.block === 'good') return 'battle.hit.block';
  if (b.finish) return 'battle.hit.finish';
  if (b.crit) return 'battle.hit.crit';
  if (b.weak) return 'battle.hit.weak';
  if (b.rush) return 'battle.hit.rush';
  return 'battle.hit.normal';
}

/**
 * The effect of one blow of 전원 협공: the last finishes; the odd lanes' (the striker's place among
 * those standing) are rushes; the rest plain. Its numbers show as crits, but no blow is one.
 * @example rallyCue(false, 1) // 'battle.hit.rush'
 */
export function rallyCue(last: boolean, lane: number): SfxKey {
  return hitCue({ finish: last, rush: lane % 2 === 1 });
}

/**
 * The effect a 막기 ring sounds as it ends `block`: only a miss has one (the blow's own sound
 * tells a block). Under 막기 판정 자동 a mistimed tap still ends 'good', so it is no miss.
 * @example ringEndCue('miss') // 'battle.ring.miss'
 */
export function ringEndCue(block: Block): SfxKey | null {
  return block === 'miss' ? 'battle.ring.miss' : null;
}
