// How a character grows (spec 2026-12-22-battle-break §5): 토벌 experience gives levels, levels add
// a little of his base stats, and levels and 강화 steps teach him new skills and lasting traits
// (CharacterDef `learns` and `traits`). Everything is worked out from the save's `exp` and
// `upgradeLevels`, so nothing new is saved. Pure: no Phaser.
import type { Progress } from './progress';
import { defaultTuning, type Tuning } from './tuning';
import type { CharacterDef, ContentPack, Element, LearnAt, Perks, TraitDef } from './types';

type LevelTuning = Pick<Tuning, 'levelMax' | 'levelExpBase' | 'levelExpStep'>;

/** A level and the experience toward the next: `have` of `need` (0 of 0 at the top level). */
export type LevelView = { level: number; have: number; need: number };

/**
 * The level `exp` gives, and how far the next one is. The first level-up takes levelExpBase, each
 * further one levelExpStep more.
 * @example levelView(70, tuning) // { level: 2, have: 10, need: 90 }
 */
export function levelView(exp: number, tuning: LevelTuning = defaultTuning): LevelView {
  let level = 1;
  let have = Math.max(0, exp);
  for (;;) {
    if (level >= tuning.levelMax) return { level, have: 0, need: 0 };
    const need = tuning.levelExpBase + (level - 1) * tuning.levelExpStep;
    if (have < need) return { level, have, need };
    have -= need;
    level += 1;
  }
}

/** A character's level from the save. */
export function levelOf(p: Pick<Progress, 'exp'>, char: string, tuning: LevelTuning = defaultTuning): number {
  return levelView(p.exp[char] ?? 0, tuning).level;
}

/** The 강화 steps a character has had, all stats together. */
export function trainedOf(p: Pick<Progress, 'upgradeLevels'>, char: string): number {
  return Object.values(p.upgradeLevels[char] ?? {}).reduce((sum, n) => sum + (n ?? 0), 0);
}

/** True when a character at `level` with `trained` 강화 steps has what `at` asks. */
function reached(at: LearnAt, level: number, trained: number): boolean {
  return level >= (at.level ?? 0) && trained >= (at.trained ?? 0);
}

/**
 * What learning asks, in words.
 * @example learnText({ level: 3 }) // '레벨 3'
 */
export function learnText(at: LearnAt): string {
  const parts = [at.level ? `레벨 ${at.level}` : '', at.trained ? `강화 ${at.trained}단계` : ''].filter(Boolean);
  return parts.join(' · ');
}

/** What a character brings into battle: his learned skills, and his learned traits as one set of perks and resistances. */
export type BattleKit = { skills: string[]; perks: Perks; resist: Partial<Record<Element, number>> };

/** The traits he has learned, in learning order. */
export function learnedTraits(char: string, p: Progress, pack: ContentPack, tuning: LevelTuning = defaultTuning): TraitDef[] {
  const [level, trained] = [levelOf(p, char, tuning), trainedOf(p, char)];
  return (pack.characters[char]?.traits ?? []).filter((t) => reached(t, level, trained));
}

/** The normal skills he has learned: his starting ones, then the learned ones in learning order. */
export function learnedSkills(char: string, p: Progress, pack: ContentPack, tuning: LevelTuning = defaultTuning): string[] {
  const def = pack.characters[char];
  const [level, trained] = [levelOf(p, char, tuning), trainedOf(p, char)];
  return [...def.skills, ...(def.learns ?? []).filter((l) => reached(l, level, trained)).map((l) => l.skill)];
}

/**
 * A character's battle kit (startBattle takes its fields as they are).
 * @example startBattle([{ defId: 'taeho', stats, ...battleKit('taeho', progress, pack, tuning) }], …)
 */
export function battleKit(char: string, p: Progress, pack: ContentPack, tuning: LevelTuning = defaultTuning): BattleKit {
  const perks: Perks = {};
  const resist: Partial<Record<Element, number>> = {};
  for (const t of learnedTraits(char, p, pack, tuning)) {
    for (const [k, v] of Object.entries(t.perks ?? {}) as [keyof Perks, number][]) perks[k] = (perks[k] ?? 0) + v;
    for (const [k, v] of Object.entries(t.resist ?? {}) as [Element, number][]) resist[k] = Math.max(resist[k] ?? 0, v);
  }
  return { skills: learnedSkills(char, p, pack, tuning), perks, resist };
}

/** One thing a character learns, as the growth screen lists it. */
export type LearnView = { kind: 'skill' | 'trait'; id: string; name: string; text: string; at: LearnAt; learned: boolean };

const order = (at: LearnAt): number => (at.level ?? 0) * 100 + (at.trained ?? 0);

/** Everything a character learns (not his starting skills), earliest first. */
export function learnList(char: string, p: Progress, pack: ContentPack, tuning: LevelTuning = defaultTuning): LearnView[] {
  const def: CharacterDef | undefined = pack.characters[char];
  if (!def) return [];
  const [level, trained] = [levelOf(p, char, tuning), trainedOf(p, char)];
  const skills = (def.learns ?? []).map((l): LearnView => {
    const sk = pack.skills[l.skill];
    return { kind: 'skill', id: l.skill, name: sk.name, text: sk.text ?? '', at: l, learned: reached(l, level, trained) };
  });
  const traits = (def.traits ?? []).map((t): LearnView => ({ kind: 'trait', id: t.id, name: t.name, text: t.text, at: t, learned: reached(t, level, trained) }));
  return [...skills, ...traits].sort((a, b) => order(a.at) - order(b.at));
}

/** What a character learned between two saves (a finished hunt, a 강화): what the result and 편성 screens announce. */
export function newlyLearned(char: string, before: Progress, after: Progress, pack: ContentPack, tuning: LevelTuning = defaultTuning): LearnView[] {
  const had = new Set(learnList(char, before, pack, tuning).filter((l) => l.learned).map((l) => l.id));
  return learnList(char, after, pack, tuning).filter((l) => l.learned && !had.has(l.id));
}

/**
 * The line a small cell shows of a learned thing's text: its last sentence, which says what it does
 * (the ones before it tell the story).
 * @example effectLine('구조대 시절부터 불에는 이골이 났다. 불 공격을 60% 덜 받는다.') // '불 공격을 60% 덜 받는다.'
 */
export function effectLine(text: string): string {
  const parts = text.split(/(?<=\.)\s+/).filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

/** What he learns next by levels alone, and next by 강화 steps alone (null when nothing is left). */
export type NextLearns = { level: LearnView | null; trained: LearnView | null };

/** The nearest thing a character still learns from levels and from 강화, for the growth bars. */
export function nextLearns(char: string, p: Progress, pack: ContentPack, tuning: LevelTuning = defaultTuning): NextLearns {
  const left = learnList(char, p, pack, tuning).filter((l) => !l.learned);
  return { level: left.find((l) => !l.at.trained) ?? null, trained: left.find((l) => l.at.trained && !l.at.level) ?? null };
}
