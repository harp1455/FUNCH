// Plain-Korean names for things the data only knows by id: scenes, quests and unlock conditions
// (docs/ui/ui-direction.md §3.12: "조건을 숨기지 않는다" — a locked thing says what it needs).
// Everything is derived from the pack, so a new pack's scenes and quests read right with no
// extra text fields. Pure: no Phaser.
import { conditionMet } from './conditions';
import { levelOf } from './growth';
import type { Progress } from './progress';
import { huntRecord } from './records';
import type { AttackType, AugmentDef, Condition, ContentPack, Element, PerkKey, RunDef, SceneDef, SkillDef, StatBlock } from './types';

/**
 * A whole number with thousands grouped by commas (docs/ui/ui-direction.md §4.4: "12,480"), rounded
 * to the nearest whole. Locale-independent.
 * @example formatNumber(12480) // '12,480'
 */
export function formatNumber(n: number): string {
  const s = Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return n < 0 && Math.round(n) !== 0 ? `-${s}` : s;
}

/** Korean stat names as the conditions print them. */
export const STAT_NAMES: Record<keyof StatBlock, string> = {
  hp: '최대 체력', atk: '공격력', def: '방어력', spd: '속도', crit: '치명타율', reflect: '반사율',
};

/**
 * Korean names of the augment tags the base pack uses (the pack has no tag names of its own yet;
 * an unknown tag shows as its id).
 */
const TAG_NAMES: Record<string, string> = {
  upper: '상체', lower: '하체', core: '코어', heat: '열기', body: '신체', weapon: '무기', armor: '방어구', agility: '민첩', luck: '행운',
};

/** An augment tag's display name, e.g. "신체"; the tag itself when unnamed. */
export function tagName(tag: string): string {
  return TAG_NAMES[tag] ?? tag;
}

const TARGET_NAMES: Record<SkillDef['target'], string> = { enemy: '적 1명', allEnemies: '적 전체', ally: '아군 1명', allAllies: '아군 전체', self: '자신' };
const KIND_NAMES: Record<SkillDef['kind'], string> = { damage: '피해', heal: '회복', guard: '방어', charge: '힘 모으기' };

/**
 * What a scene is called by its kind (critique 15): a story scene is 이야기, an adult scene is a
 * 결속 장면 (the screen that replays them is 회상), an episode is an 이벤트 장면 (토벌 뒤 이벤트, 통합
 * 할 일 8; not a season event, which the event hub shows).
 */
export const SCENE_KIND_NAMES: Record<SceneDef['kind'], string> = { story: '이야기', adult: '결속 장면', episode: '이벤트 장면' };

/** The attack types' names (spec 2026-12-22-battle-break §1). */
export const TYPE_NAMES: Record<AttackType, string> = { strike: '강타', rush: '연타', grip: '제압' };

/** What an enemy's attack is made of, as its badge and the resistances say it. */
export const ELEMENT_NAMES: Record<Element, string> = { fire: '불', metal: '쇳덩이', claw: '발톱' };

/**
 * A skill's one-line effect for the battle's skill board (§3.8): its own `text`, else whom it
 * reaches and what it does.
 * @example skillEffect(pack.skills.ren_heal) // '아군 1명 · 회복'
 */
export function skillEffect(skill: SkillDef): string {
  return skill.text ?? `${TARGET_NAMES[skill.target]} · ${KIND_NAMES[skill.kind]}`;
}

/** Stats stored as a 0..1 fraction and shown as a percentage. */
const PERCENT_STATS: readonly (keyof StatBlock)[] = ['crit', 'reflect'];

/** A condition as the UI shows it. */
export type ConditionView = {
  /** The condition in plain Korean, e.g. "태호 호감도 10 이상". */
  text: string;
  /** True when the progress meets it. */
  met: boolean;
  /** Numeric conditions only: how far along (0..1) and both values as shown ("5", "10%"). */
  progress?: { ratio: number; current: string; target: string };
};

/** A character's display name, or the id when the pack has no such character. */
export function characterName(pack: ContentPack, id: string): string {
  return pack.characters[id]?.name ?? id;
}

/** The chapter whose nodes reference `ref` with node type `type`, and the 1-based position among that type's nodes. */
function chapterSlot(pack: ContentPack, type: 'scene' | 'run', ref: string, only?: (r: string) => boolean): { title: string; n: number; of: number } | null {
  for (const ch of Object.values(pack.chapters)) {
    const refs = ch.nodes.filter((nd) => nd.type === type && (!only || only(nd.ref))).map((nd) => nd.ref);
    const i = refs.indexOf(ref);
    if (i >= 0) return { title: ch.title, n: i + 1, of: refs.length };
  }
  return null;
}

/**
 * A scene's title: an adult scene is "<character> · <stage>단계"; an episode (이벤트 장면) its
 * script's title, else its own `title`, else "<character> 이벤트" (or "이벤트"); a story scene in a chapter is
 * "<chapter title> <n>화" by its place among the chapter's story scenes, followed by the title its
 * script shows (`scriptTitles`, critique 47) in 「」; otherwise its own `title`, else its script's
 * title, else the id.
 * @example sceneTitle(pack, 'ch1_intro') // '제1장 1화 「발령」'
 */
export function sceneTitle(pack: ContentPack, sceneId: string): string {
  const s = pack.scenes[sceneId];
  if (!s) return sceneId;
  if (s.kind === 'adult' && s.char && s.stage !== undefined) return `${characterName(pack, s.char)} · ${s.stage}단계`;
  const shown = pack.scriptTitles?.[s.script]?.trim() || undefined;
  // An episode is never a chapter node (validatePack): its script's title, else its own, else whose event it is.
  if (s.kind === 'episode') return shown || s.title || (s.char ? `${characterName(pack, s.char)} 이벤트` : '이벤트');
  const slot = chapterSlot(pack, 'scene', sceneId, (r) => pack.scenes[r]?.kind === 'story');
  if (!slot) return s.title || shown || sceneId;
  return shown ? `${slot.title} ${slot.n}화 「${shown}」` : `${slot.title} ${slot.n}화`;
}

/**
 * A node's title as a line inside a card that already names its chapter (the lobby's goal card): the
 * chapter title sceneTitle puts in front ("<chapter title> <n>화") left out; any other title as it is.
 * @example inChapter('제1장 7화 「김 서린 휴게실」', '제1장') // '7화 「김 서린 휴게실」'
 */
export function inChapter(title: string, chapterTitle: string | undefined): string {
  return chapterTitle && title.startsWith(`${chapterTitle} `) ? title.slice(chapterTitle.length + 1) : title;
}

/**
 * A run's title: "<name> 토벌" when the run has a `name`, else "<chapter title> 토벌", numbered when
 * the chapter has more than one such run (a 전담 의뢰 not counted). Falls back to the run id when no
 * chapter lists it. A 전담 의뢰
 * (RunDef `commission`) is "<name> 의뢰", else "<his name> 의뢰".
 * @example runTitle(pack, 'ch1_hunt1') // '머슬팩토리 토벌'
 * @example runTitle(pack, 'taeho_commission') // '옛 구조 현장 의뢰'
 */
export function runTitle(pack: ContentPack, runId: string): string {
  const run = Object.hasOwn(pack.runs, runId) ? pack.runs[runId] : undefined;
  const named = run?.name;
  if (typeof run?.commission === 'string') return `${named || characterName(pack, run.commission)} 의뢰`;
  if (named) return `${named} 토벌`;
  const slot = chapterSlot(pack, 'run', runId, (r) => !(Object.hasOwn(pack.runs, r) && typeof pack.runs[r].commission === 'string'));
  if (!slot) return runId;
  return slot.of > 1 ? `${slot.title} 토벌 ${slot.n}` : `${slot.title} 토벌`;
}

/**
 * A run's name as a condition names it: its `name` ("머슬팩토리"), else its title (runTitle).
 * @example runName(pack, 'ch1_hunt1') // '머슬팩토리'
 */
export function runName(pack: ContentPack, runId: string): string {
  return pack.runs[runId]?.name || runTitle(pack, runId);
}

/**
 * What a run is, for its chapter node: "토벌 <n>판", with " · 판 사이 증강" when an augment is
 * picked between its battles (more than one battle and augmentChoices > 0).
 * @example runSummary(pack.runs.ch1_hunt1) // '토벌 3판 · 판 사이 증강'
 */
export function runSummary(run: Pick<RunDef, 'battles' | 'augmentChoices'>): string {
  const n = run.battles.length;
  return n > 1 && run.augmentChoices > 0 ? `토벌 ${n}판 · 판 사이 증강` : `토벌 ${n}판`;
}

/**
 * What an open run row of the chapter list says it is: runSummary, after "<his name> 전담 · " for
 * a 전담 의뢰 (RunDef `commission`). The run id when the pack has no such run.
 * @example runRowText(pack, 'taeho_commission') // '강태호 전담 · 토벌 2판 · 판 사이 증강'
 */
export function runRowText(pack: ContentPack, runId: string): string {
  if (!Object.hasOwn(pack.runs, runId)) return runId;
  const run = pack.runs[runId], what = runSummary(run);
  return typeof run.commission === 'string' ? `${characterName(pack, run.commission)} 전담 · ${what}` : what;
}

/**
 * A quest's title: the title of the run that completes it, else the quest id.
 * @example questTitle(pack, 'q_ch1_hunt1') // '제1장 토벌'
 */
export function questTitle(pack: ContentPack, questId: string): string {
  const run = Object.values(pack.runs).find((r) => r.completesQuest === questId);
  return run ? runTitle(pack, run.id) : questId;
}

/** "이야기: …", "결속 장면: …" or "이벤트 장면: …" for a scene, by its kind (a kind this build does not know reads 이야기). */
function sceneRef(pack: ContentPack, sceneId: string): string {
  const kind = pack.scenes[sceneId]?.kind;
  return `${SCENE_KIND_NAMES[kind === 'adult' || kind === 'episode' ? kind : 'story']}: ${sceneTitle(pack, sceneId)}`;
}

/** Where a flag comes from, in words: the scene that sets it, or the scene whose choice sets it. */
function flagText(pack: ContentPack, flag: string): string {
  const setter = Object.values(pack.scenes).find((s) => s.onComplete.setFlags?.includes(flag));
  if (setter) return `${sceneRef(pack, setter.id)} 열람`;
  for (const [scriptId, lines] of Object.entries(pack.scripts)) {
    if (!lines.some((l) => l.choice?.some((c) => c.set?.includes(flag)))) continue;
    const scene = Object.values(pack.scenes).find((s) => s.script === scriptId);
    if (scene) return `${sceneRef(pack, scene.id)}의 선택`;
  }
  return `조건: ${flag}`;
}

function amount(stat: keyof StatBlock | null, v: number): string {
  return stat && PERCENT_STATS.includes(stat) ? `${Math.round(v * 100)}%` : String(v);
}

/**
 * A stat value as the UI shows it: crit and reflect as a whole percentage, the rest as they are.
 * @example formatStat('crit', 0.05) // '5%'
 */
export function formatStat(stat: keyof StatBlock, v: number): string {
  return amount(stat, v);
}

function numeric(current: number, target: number, stat: keyof StatBlock | null): ConditionView['progress'] {
  const ratio = target <= 0 ? 1 : Math.max(0, Math.min(1, current / target));
  return { ratio, current: amount(stat, current), target: amount(stat, target) };
}

/**
 * One condition in plain Korean with whether it is met, and for affection, stat, level, clear and
 * medal conditions the progress toward it. Quest and scene names come from the pack (see questTitle, sceneTitle).
 * `met` is conditionMet's verdict, so it always agrees with evaluate().
 * @example describeCondition({ kind: 'affection', char: 'taeho', gte: 10 }, pack, p, statsOf)
 *          // { text: '태호 호감도 10 이상', met: false, progress: { ratio: 0.5, current: '5', target: '10' } }
 */
export function describeCondition(
  c: Condition,
  pack: ContentPack,
  p: Progress,
  statsOf: (char: string) => StatBlock,
): ConditionView {
  const met = conditionMet(c, p, statsOf);
  switch (c.kind) {
    case 'quest':
      return { text: `퀘스트: ${questTitle(pack, c.id)} 완료`, met };
    case 'flag':
      return { text: flagText(pack, c.id), met };
    case 'sceneSeen':
      return { text: `${sceneRef(pack, c.id)} 열람`, met };
    case 'affection':
      return { text: `${characterName(pack, c.char)} 호감도 ${c.gte} 이상`, met, progress: numeric(p.affection[c.char] ?? 0, c.gte, null) };
    case 'stat':
      return {
        text: `${characterName(pack, c.char)} ${STAT_NAMES[c.stat]} ${amount(c.stat, c.gte)} 이상`,
        met,
        progress: numeric(statsOf(c.char)[c.stat], c.gte, c.stat),
      };
    case 'level':
      return { text: `${characterName(pack, c.char)} 레벨 ${c.gte} 이상`, met, progress: numeric(levelOf(p, c.char), c.gte, null) };
    case 'clear':
      return { text: `${runName(pack, c.run)} ${c.gte}번 클리어`, met, progress: numeric(huntRecord(p, c.run).clears, c.gte, null) };
    case 'medal':
      return { text: `${runName(pack, c.run)} 메달 ${c.gte}개`, met, progress: numeric(huntRecord(p, c.run).medals.length, c.gte, null) };
  }
}

/**
 * A condition as one line of text: an unmet numeric condition ends with its current value.
 * @example formatCondition(view) // '태호 호감도 10 이상 (현재 5)'
 */
export function formatCondition(v: ConditionView): string {
  return !v.met && v.progress ? `${v.text} (현재 ${v.progress.current})` : v.text;
}

/**
 * An augment's stat changes as one line in mod order, e.g. "공격력 +3 · 속도 +2".
 * @example modsLine(pack.augments.war_cry) // '공격력 +3 · 속도 +2'
 */
export function modsLine(a: Pick<AugmentDef, 'mods'>): string {
  return (Object.entries(a.mods) as [keyof StatBlock, number][])
    .map(([k, v]) => `${STAT_NAMES[k]} ${v >= 0 ? '+' : ''}${formatStat(k, v)}`).join(' · ');
}

/** How a perk is printed: its name and its amount. */
type PerkLabel = { label: string; value: (v: number) => string };
const pct = (v: number): string => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`;
const share = (v: number): string => `${Math.round(v * 100)}%`;
const plus = (v: number): string => `+${v}`;
const PERK_LABELS: Record<PerkKey, PerkLabel> = {
  strikeDmg: { label: '강타 피해', value: pct }, rushDmg: { label: '연타 피해', value: pct }, gripDmg: { label: '제압 피해', value: pct },
  breaks: { label: '자세 깎기', value: plus }, downDmg: { label: '무너진 적 피해', value: pct }, rallyDmg: { label: '전원 협공 피해', value: pct },
  ultDmg: { label: '필살기 피해', value: pct }, ultStart: { label: '시작 필살기 게이지', value: plus }, ultGain: { label: '행동마다 필살기 게이지', value: plus },
  heatMax: { label: '열기 한도', value: plus }, heatStart: { label: '시작 열기', value: plus }, heatOnBreak: { label: '적이 무너질 때 열기', value: plus },
  killHeat: { label: '적을 쓰러뜨릴 때 열기', value: plus }, openGuard: { label: '전투 시작 때 방어', value: (v) => `${v}회` },
  counter: { label: '방어 중 되받아치기', value: share }, leech: { label: '무너진 적 피해 흡수', value: share }, grit: { label: '체력 절반 이하 피해', value: pct },
  endure: { label: '쓰러질 공격 버티기', value: (v) => `${v}회` }, rest: { label: '판 사이 회복', value: pct }, firstHit: { label: '처음 맞는 피해', value: (v) => pct(-v) },
  mend: { label: '회복량', value: pct }, coverHeal: { label: '대신 맞을 때 회복', value: share }, aura: { label: '적의 공격', value: (v) => pct(-v) },
};

/** One thing an augment changes, as a card's row prints it. */
export type EffectRow = { label: string; value: string };

/**
 * What an augment changes, a row each: its stats, then its rule changes with their amounts.
 * @example effectRows(pack.augments.glute_up) // [{ label: '최대 체력', value: '+8' }, { label: '제압 피해', value: '+25%' }]
 */
export function effectRows(a: Pick<AugmentDef, 'mods' | 'perks'>): EffectRow[] {
  const stats = (Object.entries(a.mods) as [keyof StatBlock, number][]).map(([k, v]) => ({ label: STAT_NAMES[k], value: `${v >= 0 ? '+' : ''}${formatStat(k, v)}` }));
  const perks = (Object.entries(a.perks ?? {}) as [PerkKey, number][]).map(([k, v]) => ({ label: PERK_LABELS[k].label, value: PERK_LABELS[k].value(v) }));
  return [...stats, ...perks];
}
