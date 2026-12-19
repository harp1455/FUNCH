import type { Progress } from './progress';
import type { ContentPack, ScriptLine } from './types';

export type { ScriptLine };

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
 * Moves to the next line without mutating `cur`. A line with choices needs a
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

  if (line.end || cur.i >= all.length - 1) return 'done';
  return { ...cur, i: cur.i + 1, flagsSet: [...cur.flagsSet], affectionDelta: { ...cur.affectionDelta }, history };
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
