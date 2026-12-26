// 전투 안내 (spec docs/superpowers/specs/2026-12-26-battle-teaching-design.md §1, §5): the five
// rules the first battles teach, each once on this device the first time its moment comes, and why
// a lost battle was lost. Each guide has a rule line (screen copy, here) and a line pool a companion
// says it with (design/narrative/scripts/lines-battle-guide.md; the user rewrites those lines).
//   weak    an ally's turn opens with an enemy weak to one of his usable skills
//   rally   전원 협공 is open on an ally's turn
//   ult     the acting ally's ultimate is full
//   heat    the third battle of a hunt, or a skill out of reach for want of 열기
//   block   an enemy is about to strike with the attack it gathered for (the first 막기 ring)
//   auto    AUTO is turned on for the first time (a notice, not a held card)
// Pure: no Phaser.
import { alive, canUse, type BattleState, type Unit } from './battle';
import type { ContentPack, SkillDef } from './types';

/** A guide's id; also the end of its line pool's id (guidePool). */
export type GuideId = 'weak' | 'rally' | 'ult' | 'heat' | 'block' | 'auto';

/** What a guide teaches: its name, the rule in one line, and who says it when its pool is empty of his lines. */
export type GuideDef = { id: GuideId; title: string; rule: string; speaker: string };

/** Every guide, in the order the help lists them. */
export const GUIDES: readonly GuideDef[] = [
  { id: 'weak', title: '약점', rule: '적 이름 옆 표시와 같은 유형의 스킬로 치면 피해가 늘고 자세가 깎인다.', speaker: 'taeho' },
  { id: 'rally', title: '자세 붕괴와 전원 협공', rule: '자세를 다 깎으면 적이 무너진다. 그때 전원 협공을 누르면 모두 한 번씩 덤비고, 차례는 줄지 않는다.', speaker: 'ijun' },
  { id: 'ult', title: '필살기', rule: '행동하고 맞을 때마다 게이지가 찬다. 가득 차면 필살기를 쓸 수 있다.', speaker: 'taeho' },
  { id: 'heat', title: '열기', rule: '기본기를 쓰면 팀의 열기가 모이고, 센 스킬은 열기를 쓴다.', speaker: 'ijun' },
  { id: 'block', title: '막기', rule: '적이 힘을 모은 다음의 큰 공격은 막을 수 있다. 고리가 원에 닿는 순간 누른다.', speaker: 'taeho' },
  { id: 'auto', title: 'AUTO', rule: 'AUTO는 행동만 고른다. 큰 공격은 고리가 원에 닿을 때 직접 눌러 막는다.', speaker: 'taeho' },
];

/** The guide `id`'s definition. */
export const guideOf = (id: GuideId): GuideDef => GUIDES.find((g) => g.id === id)!;

/**
 * The line pool guide `id` is said from (a script of lines like greet_<char>, core/lines.ts).
 * @example guidePool('weak') // 'guide_weak'
 */
export const guidePool = (id: GuideId): string => `guide_${id}`;

/** Every guide's line pool id: the pack loader reads these md scripts though no scene names them. */
export const GUIDE_POOLS: readonly string[] = GUIDES.map((g) => guidePool(g.id));

/** The battle at the moment an ally's turn opens, as the guides judge it (allyMoment). */
export type GuideMoment = {
  /** The run's battle index (0 for its first battle). */
  battle: number;
  /** A living enemy is weak to a skill the acting ally can use now. */
  weakTarget: boolean;
  /** 전원 협공 can be called now. */
  rallyReady: boolean;
  /** The acting ally's ultimate can be used now. */
  ultReady: boolean;
  /** One of the acting ally's skills is out of reach only for want of 열기. */
  heatShort: boolean;
};

/** The battle index from which the heat guide comes even when no skill is short of 열기 (a hunt's third battle). */
export const HEAT_GUIDE_BATTLE = 2;

/**
 * The guide due as an ally's turn opens, given the guides `seen` on this device: the first of weak,
 * rally, ult, heat whose moment it is and that was not seen, else null. One a turn: the next due one
 * comes at a later turn.
 * @example dueGuide(allyMoment(state, rs.index, pack), seen.ids()) // 'weak' on a new player's first turn
 */
export function dueGuide(m: GuideMoment, seen: readonly string[]): GuideId | null {
  const due: [GuideId, boolean][] = [
    ['weak', m.weakTarget],
    ['rally', m.rallyReady],
    ['ult', m.ultReady],
    ['heat', m.heatShort || m.battle >= HEAT_GUIDE_BATTLE],
  ];
  return due.find(([id, now]) => now && !seen.includes(id))?.[0] ?? null;
}

/**
 * The guide moment for the ally whose turn it is (`s.turnQueue[0]`), in battle `battle` of the run.
 * `rallyReady` and `ultReady` come from the caller (core canRally / canUltimate need the tuning).
 */
export function allyMoment(s: BattleState, battle: number, pack: ContentPack, ready: { rally: boolean; ult: boolean }): GuideMoment {
  const actor = s.units.find((u) => u.uid === s.turnQueue[0]);
  const foes = alive(s, 'enemy');
  const usable = actor ? actor.skills.filter((id) => canUse(s, actor.uid, id, pack)) : [];
  const weakTarget = usable.some((id) => pack.skills[id]?.kind === 'damage' && foes.some((f) => weakTo(f, pack.skills[id], pack)));
  const heatShort = actor ? actor.skills.some((id) => !usable.includes(id) && heatOnlyShort(s, actor, id, pack)) : false;
  return { battle, weakTarget, rallyReady: ready.rally, ultReady: ready.ult, heatShort };
}

/** Enemy `foe` is weak to `skill`'s attack type (as core battle.ts judges a weak hit). */
function weakTo(foe: Unit, skill: SkillDef, pack: ContentPack): boolean {
  return skill.type !== undefined && (pack.enemies[foe.defId]?.weak ?? []).includes(skill.type);
}

/** Skill `id` of `actor` would be usable with enough 열기 (no cooldown in the way): its heat cost is what stops it. */
function heatOnlyShort(s: BattleState, actor: Unit, id: string, pack: ContentPack): boolean {
  const sk = pack.skills[id];
  return !!sk && (actor.cooldowns[id] ?? 0) === 0 && s.heat + Math.min(0, sk.heat ?? 0) < 0;
}

/**
 * Why a lost battle was lost (spec §5), for the result's tip:
 *   big     an ally fell to the attack an enemy gathered for, met with no block (a missed ring)
 *   rounds  the round limit ran out with allies still standing
 *   worn    anything else (worn down)
 */
export type LossCause = 'big' | 'rounds' | 'worn';

/**
 * Why `s` was lost (LossCause), or null when it was not. Read from the log: an enemy's turn after
 * its `charge`, with no break or rage between, is its big attack; a `block` on an ally (logged after
 * the blow's damage) means that blow was met.
 * @example lossCause(state) // 'big'
 */
export function lossCause(s: BattleState): LossCause | null {
  if (s.result !== 'lose') return null;
  if (alive(s, 'ally').length > 0) return 'rounds';
  const allies = new Set(s.units.filter((u) => u.side === 'ally').map((u) => u.uid));
  const gathered = new Set<string>();
  let bigTurn: string | null = null;
  /** The last blow each ally took: was it the big attack, met with no block? */
  const lastBlow = new Map<string, boolean>();
  let felled = false;
  for (const e of s.log) {
    if (e.t === 'turn') bigTurn = gathered.delete(e.src) ? e.src : null;
    else if (e.t === 'charge') gathered.add(e.src);
    else if (e.t === 'break' && e.dst) {
      gathered.delete(e.dst);
      if (bigTurn === e.dst) bigTurn = null;
    } else if (e.t === 'rage') {
      gathered.delete(e.src);
      if (bigTurn === e.src) bigTurn = null;
    } else if (e.t === 'damage' && e.dst && allies.has(e.dst)) lastBlow.set(e.dst, bigTurn !== null && e.src === bigTurn);
    else if (e.t === 'block' && e.dst) lastBlow.set(e.dst, false);
    else if (e.t === 'defeat' && allies.has(e.src) && lastBlow.get(e.src)) felled = true;
  }
  return felled ? 'big' : 'worn';
}

/**
 * The guide ids stored on this device (platform/guidesSeen.ts), from their stored text: anything
 * unreadable is none seen yet.
 * @example parseSeenGuides('["weak"]') // ['weak']
 */
export function parseSeenGuides(text: string | null | undefined): string[] {
  if (typeof text !== 'string') return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((v): v is string => typeof v === 'string' && v !== ''))];
}

/** The text to store for the seen guide `ids` (parseSeenGuides reads it back). */
export function serializeSeenGuides(ids: readonly string[]): string {
  return JSON.stringify([...new Set(ids)]);
}
