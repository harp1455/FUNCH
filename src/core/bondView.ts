// The words the care room's bond block, its 과열 진정 choice and the story's first-view reward panel
// show for a companion's 결속 goal (통합 할 일 5; core/bond.ts finds the goal): which unmet
// conditions a short block lists, the line naming the next goal, the calm's effect, and the stage
// label a replay chip carries. Pure: no Phaser.
import { firstViewGains, type BondGoal } from './bond';
import { fatigueOf } from './care';
import { characterName, formatCondition, sceneTitle } from './labels';
import type { Progress } from './progress';
import { standInCondition } from './standIn';
import { firstViewHeat, releasedBy } from './story';
import type { Tuning } from './tuning';
import type { ContentPack, HeatChange, SceneDef } from './types';

/** How many unmet conditions the care room's bond block lists. */
export const BOND_MISSING_MAX = 2;

/** The fixed words of the bond block, the reward panel and the 과열 진정 choice. */
export const BOND_TEXT = {
  /** The bond block when the goal can be played now. */
  ready: '지금 볼 수 있어요',
  /** The bond block when the goal is open but he is overheated: 과열 진정 plays it. */
  calmReady: '과열 진정으로 볼 수 있어요',
  /** The bond block and the reward panel when he has no unseen scene left. */
  none: '다음 결속 준비 중',
  /** The pop when a care action opened one of his scenes. */
  opened: '새 결속 장면이 열렸어요',
  /** The reward panel's row of first-view gains. */
  gains: '처음 본 보상',
  /** The reward panel's row of the calm, and the choice popup's title. */
  calm: '과열 진정',
} as const;

/**
 * The unmet conditions of `goal` as the bond block lists them: at most `max` lines in data order
 * (labels.ts formatCondition, "… 이상 (현재 X)"), except that a scene that only stands in for content
 * this boot does not have puts its reason first, so the block says why it waits.
 * @example bondMissing(pack, goal) // ['퀘스트: 재개발 구역 토벌 완료', '강태호 공격력 25 이상 (현재 17)']
 */
export function bondMissing(pack: ContentPack, goal: BondGoal, max = BOND_MISSING_MAX): string[] {
  const unmet = goal.conditions.filter((c) => !c.met);
  // nextBond puts a stand-in's reason last, and it is never met.
  const stand = standInCondition(pack.scenes[goal.sceneId]) !== null && unmet.length > 0;
  const order = stand ? [unmet[unmet.length - 1], ...unmet.slice(0, -1)] : unmet;
  return order.slice(0, Math.max(0, max)).map(formatCondition);
}

/**
 * The reward panel's line about what comes next: the goal's title and how many of its conditions
 * are met, or 다음 결속 준비 중 when he has no scene left.
 * @example nextBondLine(goal) // '다음 결속: 강태호 · 2단계, 조건 1/4'
 */
export function nextBondLine(goal: BondGoal | null): string {
  return goal === null ? BOND_TEXT.none : `다음 결속: ${goal.title}, 조건 ${goal.met}/${goal.total}`;
}

/**
 * What a 과열 진정 does, as one line: his 히트 released to 0 and the affection it adds (tuning
 * overheatAffection).
 * @example calmEffect(6) // '히트 0, 호감도 +6'
 */
export function calmEffect(affection: number): string {
  return `히트 0, 호감도 ${affection >= 0 ? '+' : ''}${affection}`;
}

/**
 * The 과열 진정 choice's note: 다시 보기, 빨리 보기 and 스킵하기 all release his 히트 the same way.
 * @example calmNote(6) // '어느 쪽을 골라도 히트를 풀어 줘요. 히트 0, 호감도 +6'
 */
export function calmNote(affection: number): string {
  return `어느 쪽을 골라도 히트를 풀어 줘요. ${calmEffect(affection)}`;
}

/**
 * The reward panel's row for a first view that released his 히트 without a 과열 진정 (story.ts
 * releasedBy: a 결속 장면 or an attack episode, seen to its end while his 히트 was above 0).
 * @example releaseLine('강태호') // '강태호 히트 0'
 */
export function releaseLine(name: string): string {
  return `${name} 히트 0`;
}

/**
 * What the 새 결속 장면 call (PartyScene, a 강화 opened `scene`) says a first view would give on save
 * `p`, in the reward panel's order (bondReward): its first-view gains, 히트 as that view would move
 * it (bond.ts firstViewGains, story.ts firstViewHeat), then the release of his 히트 (releaseLine)
 * when the scene releases someone (story.ts releasedBy) who has some now. No release for a scene
 * already seen or a stand-in, which record nothing.
 * @example callGains(pack, { ...p, fatigue: { taeho: 40 } }, pack.scenes.taeho_adult_1, tuning) // ['강태호 공격력 +3', '강태호 히트 0']
 */
export function callGains(pack: ContentPack, p: Progress, scene: SceneDef, tuning: Pick<Tuning, 'overheatAt'>): string[] {
  const gains = firstViewGains(pack, scene, firstViewHeat(p, scene, tuning));
  const first = !p.seenScenes.includes(scene.id) && scene.standIn === undefined;
  const who = first ? releasedBy(scene) : null;
  if (who !== null && fatigueOf(p, who) > 0) gains.push(releaseLine(characterName(pack, who)));
  return gains;
}

/**
 * A replay chip's label: the scene's stage ("1단계"), else its own title, else its id.
 * @example stageLabel(pack.scenes.taeho_adult_1) // '1단계'
 */
export function stageLabel(scene: Pick<SceneDef, 'id' | 'stage' | 'title'>): string {
  return scene.stage !== undefined ? `${scene.stage}단계` : scene.title || scene.id;
}

/** What the story's reward panel shows after a 결속 장면 (StoryScene finish). */
export type BondReward = {
  /** The scene's title (labels.ts sceneTitle), e.g. "강태호 · 1단계". */
  title: string;
  /**
   * What its first view gave (core/bond.ts firstViewGains), then the release of his 히트 when this
   * view released it outside a 과열 진정 (releaseLine); empty for a replay.
   */
  gains: string[];
  /** The calm this play saved (calmEffect), or null when it calmed no one. */
  calm: string | null;
  /** The line naming his next goal (nextBondLine). */
  next: string;
};

/**
 * The reward panel for `scene` once it has ended, or null when none shows: only an adult scene
 * (or an episode of one companion) has one, and only when this play gave something, a first view's gains (`firstView`; a replay
 * and a stand-in give none), a release of his 히트 on that first view (`released`, when it was above
 * 0 and no calm counted it), or a 과열 진정 (`calm`, the affection it added; null when no one was
 * calmed). `heat` is the 히트 its onComplete.heat actually changed on that first view, one entry
 * per character (core/story.ts firstViewHeat on the progress the play started from, after the
 * calm); left out, the changes as the data gives them. `next` is his next goal on the progress
 * this play made (core/bond.ts nextBond).
 * @example bondReward(pack, pack.scenes.taeho_adult_1, { firstView: true, calm: null, released: true }, goal)
 *          // { title: '강태호 · 1단계', gains: ['강태호 공격력 +3', '강태호 히트 0'], calm: null, next: '다음 결속: 강태호 · 2단계, 조건 1/4' }
 */
export function bondReward(
  pack: ContentPack, scene: SceneDef,
  play: { firstView: boolean; calm: number | null; released?: boolean; heat?: readonly HeatChange[] }, next: BondGoal | null,
): BondReward | null {
  // An episode of one companion (통합 할 일 8) shows what its first view gave too: affection (and
  // 히트) only, since validatePack keeps stat bonuses to the 결속 장면.
  if (scene.kind !== 'adult' && !(scene.kind === 'episode' && scene.char !== undefined)) return null;
  const gains = play.firstView ? firstViewGains(pack, scene, play.heat) : [];
  if (play.firstView && play.released === true && play.calm === null && scene.char !== undefined) {
    gains.push(releaseLine(pack.characters[scene.char]?.name ?? scene.char));
  }
  const calm = play.calm === null ? null : calmEffect(play.calm);
  if (gains.length === 0 && calm === null) return null;
  return { title: sceneTitle(pack, scene.id), gains, calm, next: nextBondLine(next) };
}
