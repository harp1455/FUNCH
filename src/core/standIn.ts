// Scenes that stand in for content this boot does not have (critique 새1). The repository never
// holds an adult scene's real script (tools/script-editor/FORMAT.md §4.7), so the base pack's adult
// scripts are dummies; and when the installed pack cannot be used at boot (none yet, read too slowly,
// unreadable, not valid), the story scenes play from the repository's copies while the real
// scripts wait in the installed pack. Recording such a scene would mark the real one seen, with its
// bonus and the choices of the wrong text, so it would never show NEW nor play later. A stand-in
// is therefore shown locked with the reason, never played (not even as a replay: it would show
// the stand-in's text) and never recorded.
// Pure: no Phaser.
import type { ConditionView } from './labels';
import type { Progress } from './progress';
import type { ContentPack, SceneDef, ScriptLine, StandIn, StatBlock } from './types';

/**
 * Where this boot's content came from: `local` when the build has no content server (a web or
 * development build: every scene plays as it is), `installed` when the installed pack is merged,
 * `fallback` when there is a server but the base pack alone is used.
 */
export type ContentSource = 'local' | 'installed' | 'fallback';

/** The line a stand-in shows where its conditions are listed (a locked card or chapter node). */
export const STAND_IN_TEXT: Record<StandIn, string> = {
  missing: '콘텐츠를 받으면 열립니다',
  unloaded: '받은 콘텐츠를 읽으면 열립니다',
};

/** The save's mark that repairStandIns has run (Progress `repairs`). */
export const STAND_IN_REPAIR = 'stand-in-scenes';

/** What standIns needs to know about this boot. */
export type StandInInput = {
  /** The pack the game plays with. */
  pack: ContentPack;
  source: ContentSource;
  /** The script ids the installed pack gives (empty unless `source` is `installed`). */
  installedScripts: ReadonlySet<string>;
  /**
   * The scripts the last installed pack used at boot gave, as id to scriptHash (kept in the store
   * between launches).
   */
  serverScripts: ReadonlyMap<string, string>;
};

/**
 * A short fingerprint of a script's lines (FNV-1a over their JSON), so that a fallback boot can tell
 * a repository copy that is the same as the server's from one that is not. The sound and screen
 * cues (`music`, `sfx`, `screen`; 통합 할 일 13) are left out, so a script whose cues alone were
 * filled in on the server still plays from the repository's copy, and lines without them hash as
 * they did before the cues.
 * @example scriptHash(pack.scripts.ch1_intro) // e.g. '9f3a61c2'
 */
export function scriptHash(lines: readonly ScriptLine[] | undefined): string {
  const bare = Array.isArray(lines)
    ? lines.map((l) => {
      if (l === null || typeof l !== 'object') return l;
      const { music: _m, sfx: _s, screen: _f, ...rest } = l;
      return rest;
    })
    : lines;
  const text = JSON.stringify(bare ?? null);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * Which scenes stand in for content this boot does not have, by scene id. On an `installed` boot an
 * adult or episode scene whose script the installed pack does not give is `missing`. On a `fallback` boot a
 * scene whose script the last installed pack gave is `unloaded` when the pack's copy here (the
 * repository's) is not the same (scriptHash), and plays when it is; an adult scene whose script it
 * (or episode) did not give is `missing`. None on a `local` boot.
 * @example standIns({ pack, source: 'installed', installedScripts: new Set(Object.keys(installed.scripts)), serverScripts })
 */
export function standIns(input: StandInInput): Map<string, StandIn> {
  const { pack, source, installedScripts, serverScripts } = input;
  const out = new Map<string, StandIn>();
  if (source === 'local') return out;
  for (const s of Object.values(pack.scenes)) {
    if (source === 'fallback') {
      const given = serverScripts.get(s.script);
      if (given !== undefined) {
        if (given !== scriptHash(pack.scripts[s.script])) out.set(s.id, 'unloaded');
        continue;
      }
    }
    // An episode's real script also comes from the content server alone (통합 할 일 8: the user
    // writes every event in the editor app), so one the installed pack does not give waits too.
    if ((s.kind === 'adult' || s.kind === 'episode') && !installedScripts.has(s.script)) out.set(s.id, 'missing');
  }
  return out;
}

/** True when scene `id` is in the pack and stands in for nothing, so a screen may play it. */
export function playable(pack: ContentPack, id: string): boolean {
  const s = pack.scenes[id];
  return s !== undefined && s.standIn === undefined;
}

/**
 * `pack` with each scene's `standIn` set from `marks` and taken off every other scene (a mark a
 * pack carries itself is never kept). The scenes are new objects; `pack` is not changed.
 * @example const playing = markStandIns(pack, standIns({ ... }));
 */
export function markStandIns(pack: ContentPack, marks: ReadonlyMap<string, StandIn>): ContentPack {
  const scenes: Record<string, SceneDef> = {};
  for (const [id, s] of Object.entries(pack.scenes)) {
    const { standIn: _carried, ...rest } = s;
    const mark = marks.get(id);
    scenes[id] = mark ? { ...rest, standIn: mark } : rest;
  }
  return { ...pack, scenes };
}

/**
 * The status of a done node whose scene stands in this boot (its conditions end with the reason,
 * chapter.ts chapterNodes): it stays done, and says when its replay opens. Null for any other node.
 * @example doneStandInText(node.conditions) // '완료, 다시 보기는 받은 콘텐츠를 읽으면 열립니다'
 */
export function doneStandInText(conditions: readonly ConditionView[]): string | null {
  const reasons: readonly string[] = Object.values(STAND_IN_TEXT);
  const reason = conditions.find((c) => !c.met && reasons.includes(c.text));
  return reason ? `완료, 다시 보기는 ${reason.text}` : null;
}

/** A stand-in's reason as one unmet condition, or null for a scene that plays. */
export function standInCondition(s: Pick<SceneDef, 'standIn'> | undefined): ConditionView | null {
  return s?.standIn ? { text: STAND_IN_TEXT[s.standIn], met: false } : null;
}

/**
 * Takes back, once per save, what the dummy adult scenes gave before this build (an older build
 * recorded them): each seen scene marked `missing` is not seen any more, and its `statBonus` and
 * `onComplete.affection` are taken off, never past zero; flags stay. Marks the save with STAND_IN_REPAIR, also when
 * there is nothing to take back. Null when the save already has the mark. Run it only on a boot
 * whose installed pack was used (ContentSource `installed`), where `missing` is certain.
 * @example const fixed = repairStandIns(progress, pack); if (fixed) await save(fixed);
 */
export function repairStandIns(p: Progress, pack: ContentPack): Progress | null {
  if (p.repairs?.includes(STAND_IN_REPAIR)) return null;
  const out = structuredClone(p);
  out.repairs = [...(p.repairs ?? []), STAND_IN_REPAIR];
  for (const id of p.seenScenes) {
    const s = pack.scenes[id];
    if (s?.standIn !== 'missing') continue;
    out.seenScenes = out.seenScenes.filter((x) => x !== id);
    const { statBonus, affection } = s.onComplete;
    if (statBonus) {
      const cur = out.sceneBonuses[statBonus.char];
      for (const [k, v] of Object.entries(statBonus.mods) as [keyof StatBlock, number][]) {
        if (!cur || cur[k] === undefined || v === 0) continue;
        // Never past zero toward the other side: the pack may give another bonus now than the one
        // recorded then. Only a total on the bonus's side is cut off at zero; a total another
        // scene took to the other side just moves back by the bonus.
        const had = cur[k], left = had - v;
        if (left === 0 || (Math.sign(had) === Math.sign(v) && Math.sign(left) !== Math.sign(v))) delete cur[k];
        else cur[k] = left;
      }
    }
    if (affection) out.affection[affection.char] = Math.max(0, (out.affection[affection.char] ?? 0) - affection.delta);
  }
  return out;
}

/**
 * The boot's save repair: repairStandIns on a boot that used the installed pack with a save it may
 * write (not locked, save.ts loadSave), else null (nothing to write). On a `fallback` boot `missing`
 * is not certain (the installed pack may give the scene), and a `local` boot marks nothing.
 * @example const fixed = repairOnBoot(progress, pack, { source, locked }); if (fixed) void save(fixed);
 */
export function repairOnBoot(p: Progress, pack: ContentPack, boot: { source: ContentSource; locked: boolean }): Progress | null {
  return boot.source === 'installed' && !boot.locked ? repairStandIns(p, pack) : null;
}
