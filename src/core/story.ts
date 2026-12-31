import { addFatigue, fatigueOf } from './care';
import { episodeOpen } from './episodes';
import { evaluate } from './conditions';
import { completeScene, type Progress } from './progress';
import { SOUND_NAME } from './scriptMd';
import { playable } from './standIn';
import { effectiveStats } from './stats';
import { defaultTuning, type Tuning } from './tuning';
import type { ContentPack, HeatChange, SceneDef, ScriptLine, StatBlock } from './types';

export type { ScriptLine };

/** Where a scene goes on after its end (SceneDef `next`). */
export type SceneChain = { scene: string } | { run: string };

/**
 * Where the first play of `def` goes on: its `next`, or null on a replay or when it has none.
 * `replay` is decided before the scene is marked seen. The story screen asks chainTarget, which
 * also checks that a scene it leads to may open.
 */
export function afterScene(def: SceneDef, replay: boolean): SceneChain | null {
  return replay ? null : def.next ?? null;
}

/** The stats of a character the pack does not have: a `stat` condition on him is never met. */
const NO_STATS: StatBlock = { hp: 0, atk: 0, def: 0, spd: 0, crit: 0, reflect: 0 };

/**
 * Where a scene that has just ended goes on: afterScene's chain, once its target may open. A run
 * (its party screen) always may. A scene may when it is playable (standIn.ts), its `requires` are
 * met by `after` — the progress with the ended scene recorded (finishStory), or the same progress
 * when nothing changed — judged with each character's effective stats in that same progress, and,
 * an adult or episode scene, `after` has not seen it yet. Null on a replay, for a scene without `next`, or
 * when the target may not open (the story screen then goes back where it came from).
 * @example const chain = chainTarget(ctx.pack, next, this.def, this.replay); // after commitProgress(this, next)
 */
export function chainTarget(pack: ContentPack, after: Progress, def: SceneDef, replay: boolean): SceneChain | null {
  const chain = afterScene(def, replay);
  if (!chain || 'run' in chain) return chain;
  const target = Object.hasOwn(pack.scenes, chain.scene) ? pack.scenes[chain.scene] : undefined;
  if (!target || !playable(pack, target.id)) return null;
  if ((target.kind === 'adult' || target.kind === 'episode') && after.seenScenes.includes(target.id)) return null;
  const stats = (char: string): StatBlock => (Object.hasOwn(pack.characters, char) ? effectiveStats(char, after, pack) : NO_STATS);
  if (target.kind === 'episode') return episodeOpen(pack, after, stats, target) ? chain : null;
  return evaluate(target.requires, after, stats).ok ? chain : null;
}

/**
 * The story scene the party screen's 출격 for `runId` plays before the run (RunDef `intro`): its
 * id while it is a story scene of the pack, playable (standIn.ts) and not in `seenScenes`; null
 * for a run without one, an unknown run or scene, a stand-in, or an intro already seen. Ask it with
 * the progress that holds the party about to go out.
 * @example const intro = runIntro(ctx.pack, next, runId); if (intro) wipeTo(this, theme, 'Story', { sceneId: intro, run: runId });
 */
export function runIntro(pack: ContentPack, p: Progress, runId: string): string | null {
  const id = Object.hasOwn(pack.runs, runId) ? pack.runs[runId].intro?.scene : undefined;
  if (id === undefined || !Object.hasOwn(pack.scenes, id) || pack.scenes[id].kind !== 'story') return null;
  return playable(pack, id) && !p.seenScenes.includes(id) ? id : null;
}

/**
 * The story a won 전담 의뢰 (RunDef `commission`) plays after it (RunDef `next`) while it is still
 * unseen: only a won result screen offers it otherwise (「이야기 계속」), so a player who went back to
 * the lobby before tapping that gets it from the 의뢰's row instead (its 3단계 waits on it). Its id while the run is a commission whose
 * quest is done and its `next` is a playable story scene of the pack not in `seenScenes`; null for
 * any other run (a main-path hunt's story has a row of its own), an unknown run or scene, a stand-in.
 * @example const after = commissionAfter(ctx.pack, ctx.progress, n.ref); if (after) this.go('Story', { sceneId: after });
 */
export function commissionAfter(pack: ContentPack, p: Progress, runId: string): string | null {
  const run = Object.hasOwn(pack.runs, runId) ? pack.runs[runId] : undefined;
  if (!run || typeof run.commission !== 'string' || run.completesQuest === undefined || !p.questsDone.includes(run.completesQuest)) return null;
  const id = run.next?.scene;
  if (id === undefined || !Object.hasOwn(pack.scenes, id) || pack.scenes[id].kind !== 'story') return null;
  return playable(pack, id) && !p.seenScenes.includes(id) ? id : null;
}

/** True while the opening scene has not been seen: the title then opens it instead of the lobby. */
export function openingDue(p: Progress, openingScene: string): boolean {
  return !p.seenScenes.includes(openingScene);
}

/** Position inside a script plus everything the player's choices changed so far. */
export type StoryCursor = {
  scriptId: string;
  /** Index of the current line. */
  i: number;
  /** Flags set by chosen options, no duplicates. */
  flagsSet: string[];
  /** Summed affection change per character. */
  affectionDelta: Record<string, number>;
  /** Indexes of lines already passed, in the order they were read. */
  history: number[];
};

function lines(cur: StoryCursor, pack: ContentPack): ScriptLine[] {
  const script = pack.scripts[cur.scriptId];
  if (!script) throw new Error(`unknown script '${cur.scriptId}'`);
  return script;
}

/** Starts a script at its first line. Throws on an unknown script id. */
export function startStory(scriptId: string, pack: ContentPack): StoryCursor {
  const cur: StoryCursor = { scriptId, i: 0, flagsSet: [], affectionDelta: {}, history: [] };
  if (lines(cur, pack).length === 0) throw new Error(`script '${scriptId}' is empty`);
  return cur;
}

/** The line the cursor points at. */
export function current(cur: StoryCursor, pack: ContentPack): ScriptLine {
  const line = lines(cur, pack)[cur.i];
  if (!line) throw new Error(`script '${cur.scriptId}' has no line ${cur.i}`);
  return line;
}

/**
 * Moves to the next line (the line's `goto` when it has one) without mutating `cur`. A line with choices needs a
 * valid `choiceIndex` (throws otherwise); picking one applies its flags and
 * affection and jumps to its `goto`. Returns 'done' after an `end` line or the
 * last line.
 */
export function advance(cur: StoryCursor, pack: ContentPack, choiceIndex?: number): StoryCursor | 'done' {
  const all = lines(cur, pack);
  const line = current(cur, pack);
  const history = [...cur.history, cur.i];

  if (line.choice && line.choice.length > 0) {
    const pick = choiceIndex === undefined ? undefined : line.choice[choiceIndex];
    if (!pick) throw new Error(`line ${cur.i} of '${cur.scriptId}' needs a valid choice index, got ${choiceIndex}`);
    if (!Number.isInteger(pick.goto) || pick.goto < 0 || pick.goto >= all.length) {
      throw new Error(`choice goto ${pick.goto} out of range in '${cur.scriptId}'`);
    }
    const flagsSet = [...cur.flagsSet];
    for (const f of pick.set ?? []) if (!flagsSet.includes(f)) flagsSet.push(f);
    const affectionDelta = { ...cur.affectionDelta };
    if (pick.affection) {
      const { char, delta } = pick.affection;
      affectionDelta[char] = (affectionDelta[char] ?? 0) + delta;
    }
    return { ...cur, i: pick.goto, flagsSet, affectionDelta, history };
  }

  if (line.end) return 'done';
  if (line.goto !== undefined) {
    if (!Number.isInteger(line.goto) || line.goto < 0 || line.goto >= all.length) {
      throw new Error(`line ${cur.i} goto ${line.goto} out of range in '${cur.scriptId}'`);
    }
  } else if (cur.i >= all.length - 1) return 'done';
  return { ...cur, i: line.goto ?? cur.i + 1, flagsSet: [...cur.flagsSet], affectionDelta: { ...cur.affectionDelta }, history };
}

/**
 * The most recent `n` lines in read order; the current line is the last
 * element. Follows the cursor's history so goto jumps are handled. n <= 0 gives [].
 */
export function backlog(cur: StoryCursor, pack: ContentPack, n: number): ScriptLine[] {
  if (n <= 0) return [];
  const all = lines(cur, pack);
  return [...cur.history, cur.i].slice(-n).map((idx) => all[idx]);
}

/**
 * Returns new progress with the story's flags and affection changes applied.
 * Does not touch `seenScenes`; completing the scene does that.
 */
export function applyStory(p: Progress, cur: StoryCursor): Progress {
  const flags = [...p.flags];
  for (const f of cur.flagsSet) if (!flags.includes(f)) flags.push(f);
  const affection = { ...p.affection };
  for (const [char, d] of Object.entries(cur.affectionDelta)) affection[char] = (affection[char] ?? 0) + d;
  return { ...p, flags, affection };
}

/** What the stage shows at a cursor: the background and CG in effect, and who stands on stage. */
export type Stage = {
  /** The background key in effect, or null for none. */
  bg: string | null;
  /** The CG key in effect, or null when no CG is up. */
  cg: string | null;
  /** The characters on stage, left to right, each in its slot (see stageAt). */
  portraits: NonNullable<ScriptLine['portrait']>;
};

/** The most characters on stage at once (the three standing slots). */
export const STAGE_MAX = 3;
/** Slots by how many stand: one in the centre, two left and right, three across. */
const STAGE_SLOTS: Record<number, ('left' | 'center' | 'right')[]> = {
  1: ['center'], 2: ['left', 'right'], 3: ['left', 'center', 'right'],
};

/**
 * The stage at the cursor (docs/handoff/03-content-pack-format.md §4.1). `bg` and `cg` carry
 * over from the lines read so far — the cursor's history, so a branch not taken never counts —
 * until a later line changes them: `"cg": ""` closes the CG, and a line with a `bg` closes it
 * too (a change of place) unless that line brings its own `cg`; `"bg": ""` clears the
 * background. The cast carries over the same way (spec 2026-12-21-lobby-care-overheat §6): a
 * line's `portrait` characters come on stage (a speaker, or md `[등장: …]`) and stay until a
 * change of place (`bg`) or an `exit` (`*` clears the stage); a fourth one pushes out the one who
 * was last mentioned longest ago. They stand in order of coming on: one in the centre, two left
 * and right, three left / centre / right. A character keeps the pose he was last given (md `[모습: …]`) for as long
 * as he stays on stage.
 * @example const { bg, cg, portraits } = stageAt(cur, pack);
 */
export function stageAt(cur: StoryCursor, pack: ContentPack): Stage {
  const all = lines(cur, pack);
  let bg: string | null = null;
  let cg: string | null = null;
  let cast: { char: string; pose?: string; seen: number }[] = [];
  const path = [...cur.history, cur.i];
  path.forEach((idx, step) => {
    const line = all[idx];
    if (!line) return;
    if (line.bg !== undefined) {
      bg = line.bg === '' ? null : line.bg;
      cg = null;
      cast = [];
    }
    if (line.cg !== undefined) cg = line.cg === '' ? null : line.cg;
    for (const x of line.exit ?? []) cast = x === '*' ? [] : cast.filter((c) => c.char !== x);
    // An entrance and speech can share a line. Preserve entry order, but rank the
    // speaker after the other entrants when choosing the least recent mention.
    for (const p of line.portrait ?? []) {
      const person = pack.characters[p.char];
      const spoke = line.speaker !== undefined && (line.speaker === person?.name || person?.aka?.includes(line.speaker));
      const seen = step * 2 + (spoke ? 1 : 0);
      const on = cast.find((c) => c.char === p.char);
      if (on) {
        if (p.pose !== undefined) on.pose = p.pose;
        on.seen = seen;
        continue;
      }
      if (cast.length >= STAGE_MAX) {
        const oldest = cast.reduce((a, b) => (b.seen < a.seen ? b : a));
        cast = cast.filter((c) => c !== oldest);
      }
      cast.push({ char: p.char, pose: p.pose, seen });
    }
  });
  const slots = STAGE_SLOTS[cast.length] ?? [];
  return {
    bg, cg,
    portraits: cast.map((c, i) => ({ char: c.char, ...(c.pose !== undefined ? { pose: c.pose } : {}), pos: slots[i] })),
  };
}

/**
 * True when the cursor is on the scene's last page: an `end` line, or the script's last line,
 * without choices (the next advance() returns 'done'). Skip stops here.
 */
export function atEnd(cur: StoryCursor, pack: ContentPack): boolean {
  const line = current(cur, pack);
  if (line.choice && line.choice.length > 0) return false;
  return line.end === true || (line.goto === undefined && cur.i >= lines(cur, pack).length - 1);
}

// The story's cues (통합 할 일 13, spec docs/superpowers/specs/2026-12-30-sound-design.md rules 8-11).
// A pack's script lines are not checked for them (content.ts validatePack): a value that is not a
// sound name, or a field of the wrong kind, is passed over here, so a bad cue costs the pack nothing.

const isSound = (v: unknown): v is string => typeof v === 'string' && SOUND_NAME.test(v);
const SCREEN_FX: ReadonlySet<unknown> = new Set(['shake', 'flash']);

/**
 * The music the story plays at the cursor: the last line along the lines read so far (the cursor's
 * history, as stageAt, so a branch not taken never counts) that names one; '' is `[음악: 끄기]`, no
 * music. Undefined when none of them does: the story then plays the table's own (data/sounds.json
 * `story`). So a skip, a replay or a branch plays what reading there would.
 * @example ctx.sound.music(musicAt(cur, pack) ?? SOUND_TABLE.music.story)
 */
export function musicAt(cur: StoryCursor, pack: ContentPack): string | undefined {
  const all = lines(cur, pack), path = [...cur.history, cur.i];
  for (let k = path.length - 1; k >= 0; k--) {
    const m = all[path[k]]?.music;
    if (m === '' || isSound(m)) return m;
  }
  return undefined;
}

/** The effects `line` sounds once as it shows (its `sfx`), by sound name. */
export function lineSfx(line: ScriptLine): string[] {
  return Array.isArray(line.sfx) ? line.sfx.filter(isSound) : [];
}

/** What `line` does to the screen as it shows (its `screen`): shake, flash. */
export function lineScreen(line: ScriptLine): ('shake' | 'flash')[] {
  return Array.isArray(line.screen) ? line.screen.filter((x) => SCREEN_FX.has(x)) : [];
}

/**
 * Every effect `script` sounds, once each in order of first use: what the story reads ahead when it
 * opens (SoundPlayer.prepare), so its cues sound at once.
 */
export function scriptSfx(script: readonly ScriptLine[] | undefined): string[] {
  const out = new Set<string>();
  for (const line of script ?? []) for (const name of lineSfx(line)) out.add(name);
  return [...out];
}

/**
 * Whose 히트 (Progress.fatigue) the first full view of `scene` releases to 0: the `char` of a 결속
 * 장면 (kind adult), or of an attack episode (the heat the mutant's 염 piled on him is released
 * inside the event); null for any other scene (a story, a place or story episode).
 * @example releasedBy(pack.scenes.taeho_adult_1) // 'taeho'
 */
export function releasedBy(scene: SceneDef): string | null {
  if (scene.char === undefined) return null;
  if (scene.kind === 'adult') return scene.char;
  if (scene.kind === 'episode' && scene.episode?.type === 'attack') return scene.char;
  return null;
}

/**
 * A scene's onComplete.heat as a list in data order: the one change, or the list of them (a pack
 * may give either form); [] when it has none (null, which validatePack lets through, reads as none).
 * @example sceneHeat(pack.scenes.ch1_firstheat) // [{ char: 'taeho', delta: 100 }, { char: 'ijun', delta: -100 }]
 */
export function sceneHeat(scene: Pick<SceneDef, 'onComplete'>): readonly HeatChange[] {
  const h = scene.onComplete.heat;
  return h === undefined || h === null ? [] : Array.isArray(h) ? h : [h];
}

/**
 * `p` with the 히트 part of a first full view of `scene` (finishStory): its release (releasedBy,
 * only when he had some, so a save gains no empty entry), then each onComplete.heat change in
 * order, kept within 0..tuning.overheatAt. A change that moves nothing (a negative one on 0, a
 * positive one at 과열) writes nothing, so it adds no empty entry either. Input untouched.
 */
function viewHeat(p: Progress, scene: SceneDef, tuning: Pick<Tuning, 'overheatAt'>): Progress {
  const who = releasedBy(scene);
  let out = who !== null && fatigueOf(p, who) > 0 ? { ...p, fatigue: { ...p.fatigue, [who]: 0 } } : p;
  for (const h of sceneHeat(scene)) {
    const next = addFatigue(out, { [h.char]: h.delta }, tuning);
    if (fatigueOf(next, h.char) !== fatigueOf(out, h.char)) out = next;
  }
  return out;
}

/**
 * What onComplete.heat does on a first full view of `scene` from progress `p`, as finishStory
 * applies it: after the release (releasedBy), each change in order and clamped, then one entry per
 * character (in the order the scene first names him) with the change actually made; none for a
 * character it left where the release put him. [] where finishStory records nothing: a replay
 * (`scene` already seen) or a stand-in. The reward panel and the 새 결속 장면 call show these
 * (core/bond.ts firstViewGains).
 * @example firstViewHeat({ ...p, fatigue: { ijun: 34 } }, pack.scenes.ch1_firstheat, tuning)
 *          // [{ char: 'taeho', delta: 100 }, { char: 'ijun', delta: -34 }]
 */
export function firstViewHeat(p: Progress, scene: SceneDef, tuning: Pick<Tuning, 'overheatAt'> = defaultTuning): HeatChange[] {
  if (p.seenScenes.includes(scene.id) || scene.standIn !== undefined) return [];
  const from = viewHeat(p, { ...scene, onComplete: {} }, tuning), to = viewHeat(p, scene, tuning);
  return [...new Set(sceneHeat(scene).map((h) => h.char))]
    .map((char) => ({ char, delta: fatigueOf(to, char) - fatigueOf(from, char) }))
    .filter((h) => h.delta !== 0);
}

/**
 * Progress once a scene has played to the end. The first time: the choices' flags and
 * affection (applyStory), then the scene's onComplete with `seenScenes` (completeScene), then
 * 히트: a 결속 장면 or an attack episode releases its character's to 0 (releasedBy; only when he
 * had some, so a save gains no empty entry), and after that each onComplete.heat change (one, or
 * a list in order: sceneHeat) is added, kept within 0..tuning.overheatAt (viewHeat). A replay —
 * the scene already in `seenScenes` — changes nothing and returns `p` itself, so a scene's bonus,
 * its choices and its 히트 count once; so does a scene that stands in for content this boot does
 * not have (SceneDef standIn: never recorded). (The calm 과열 진정 gives is the caller's: StoryScene
 * applies calmOverheat before this.)
 * @example if (next === 'done') void commitProgress(this, finishStory(ctx.progress, cur, scene, ctx.tuning));
 */
export function finishStory(p: Progress, cur: StoryCursor, scene: SceneDef, tuning: Pick<Tuning, 'overheatAt'> = defaultTuning): Progress {
  if (p.seenScenes.includes(scene.id) || scene.standIn !== undefined) return p;
  return viewHeat(completeScene(applyStory(p, cur), scene), scene, tuning);
}
