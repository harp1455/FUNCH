import type { ContentPack, SceneDef, StatBlock } from './types';
import { defaultTuning, type Tuning } from './tuning';

/**
 * Schema version of `Progress`; the save layer aliases this as its save version.
 * v2 added `playerName` (R24: the protagonist is a blank character the player names).
 */
export const PROGRESS_VERSION = 2;

/** All persistent player progress. Plain JSON-serialisable data. */
export type Progress = {
  version: number;
  chapter: string;
  questsDone: string[];
  flags: string[];
  seenScenes: string[];
  affection: Record<string, number>;
  upgradeLevels: Record<string, Partial<Record<keyof StatBlock, number>>>;
  sceneBonuses: Record<string, Partial<StatBlock>>;
  outfit: Record<string, string>;
  party: string[];
  roster: string[];
  exp: Record<string, number>;
  currency: number;
  /** The name the player gave the protagonist; '' until the title's name entry is confirmed. */
  playerName: string;
};

/**
 * Fresh progress for a new game. Roster is every pack character (pack order),
 * party is the first one, `affection`/`exp` hold an explicit 0 per roster
 * character, and each outfit is the first with no requirements.
 */
export function newProgress(pack: ContentPack, tuning: Tuning = defaultTuning): Progress {
  const roster = Object.keys(pack.characters);
  const p: Progress = {
    version: PROGRESS_VERSION,
    chapter: tuning.startChapter,
    questsDone: [],
    flags: [],
    seenScenes: [],
    affection: {},
    upgradeLevels: {},
    sceneBonuses: {},
    outfit: {},
    party: roster.length > 0 ? [roster[0]] : [],
    roster,
    exp: {},
    currency: 0,
    playerName: '',
  };
  for (const id of roster) {
    p.affection[id] = 0;
    p.exp[id] = 0;
    const open = pack.characters[id].outfits.find((o) => o.requires.length === 0);
    if (open) p.outfit[id] = open.id;
  }
  return p;
}

/**
 * Applies a scene's `onComplete` without mutating `p`: marks it seen, sums
 * `statBonus` mods per stat, appends new flags, adds the affection delta.
 * A scene already seen returns `p` unchanged (same object).
 */
export function completeScene(p: Progress, scene: SceneDef): Progress {
  if (p.seenScenes.includes(scene.id)) return p;
  const out = structuredClone(p);
  out.seenScenes.push(scene.id);
  const { statBonus, setFlags, affection } = scene.onComplete;
  if (statBonus) {
    const cur = (out.sceneBonuses[statBonus.char] ??= {});
    for (const [k, v] of Object.entries(statBonus.mods) as [keyof StatBlock, number][]) {
      cur[k] = (cur[k] ?? 0) + v;
    }
  }
  for (const f of setFlags ?? []) if (!out.flags.includes(f)) out.flags.push(f);
  if (affection) out.affection[affection.char] = (out.affection[affection.char] ?? 0) + affection.delta;
  return out;
}

/**
 * Adds `delta` affection to one character without mutating `p` (a missing entry counts as 0).
 * The lobby's 케어 (care) uses it with `tuning.talkAffection`.
 */
export function addAffection(p: Progress, char: string, delta: number): Progress {
  return { ...p, affection: { ...p.affection, [char]: (p.affection[char] ?? 0) + delta } };
}

/**
 * The name entry's rule: the input trimmed, or null when that is empty or longer than `max`
 * UTF-16 code units (`string.length`, as the global constraints count text).
 * @example normalizePlayerName('  한결 ', tuning.playerNameMax) // '한결'
 */
export function normalizePlayerName(raw: string, max: number): string | null {
  const name = raw.trim();
  return name.length === 0 || name.length > max ? null : name;
}
