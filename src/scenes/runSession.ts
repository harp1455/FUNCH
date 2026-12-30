// The run in progress, shared by the four run screens (Run, Battle, Augment, Result) through the
// game registry under 'run': the core RunState, the battle toggles the player set (AUTO and 2×
// carry from battle to battle, and into the next run), and the damage each member has dealt so
// far (the result screen stands the one who dealt the most in the middle), and why a lost run's
// last battle was lost (the result's tip). The rules stay in core/run.ts; this only keeps what they
// return between screens. Every change is also kept in the save (setRun → ctx.ts commitRun, core/
// runSave.ts; 통합 할 일 10): a run left when the app closed is offered again in the lobby
// (resumePopup.ts) and restored by restoreRun, in front of the battle it was in.
import type * as Phaser from 'phaser';
import type { LossCause } from '../core/battleGuide';
import { hotFixed, sortieParty } from '../core/care';
import { chapterNodes, sortieRun } from '../core/chapter';
import { fixedMembers } from '../core/party';
import { foughtBefore, pickAugment, startRun, type RunState } from '../core/run';
import { savedRun, type SavedRun } from '../core/runSave';
import { battleStart } from '../core/settings';
import { canSweep, sweepRun } from '../core/sweep';
import { params } from '../hook';
import { commitRun, getCtx, statsOf, type GameCtx } from './ctx';
import type { EventReturn } from './eventRoute';

/** The registry key of the current RunSession. */
export const RUN_KEY = 'run';

/** One run in progress. Replaced whole (never mutated) when it changes. */
export type RunSession = {
  rs: RunState;
  /** Battle AUTO: allies act on their own. */
  auto: boolean;
  /** Battle 2×: battle effects play at config battleFastScale. */
  fast: boolean;
  /** Damage dealt so far in this run, by character id (hits and reflected damage). */
  dealt: Record<string, number>;
  /**
   * The event hub the run was started from (an event's hunt, eventRoute.ts): the result goes back
   * there instead of the lobby, and 다시 토벌 keeps it. Absent for every other run.
   */
  back?: EventReturn;
  /**
   * Why the run's last battle was lost (spec 2026-12-26-battle-teaching §5), set by the battle that
   * ends the run lost: the result's tip reads it. Absent for a run that ended any other way (won,
   * given up from the run hub, the battle rules failing).
   */
  loss?: RunLoss;
};

/** How the battle that lost a run was lost: its cause (core battleGuide lossCause) and whether AUTO was on then. */
export type RunLoss = { cause: LossCause; auto: boolean };

/** The run in progress, or null when there is none. */
export function getRun(scene: Phaser.Scene): RunSession | null {
  return (scene.registry.get(RUN_KEY) as RunSession | undefined) ?? null;
}

/**
 * Stores the run in progress (null ends it) and keeps it in the save (ctx.ts commitRun): every
 * boundary between the run screens calls this, so the save always holds the run as it stands.
 * Ending it writes nothing when the save no longer keeps it (the result's settle: finishRun took it
 * out in the write that paid the run).
 */
export function setRun(scene: Phaser.Scene, session: RunSession | null): void {
  scene.registry.set(RUN_KEY, session);
  void commitRun(scene, session ? toSaved(session) : null);
}

/** What the save keeps of a session (core/runSave.ts SavedRun). */
function toSaved(s: RunSession): SavedRun {
  return { rs: s.rs, auto: s.auto, fast: s.fast, dealt: s.dealt, ...(s.back ? { back: s.back } : {}), ...(s.loss ? { loss: s.loss } : {}) };
}

/**
 * The run the save keeps (core/runSave.ts savedRun), when no run is in progress this launch: the one
 * the lobby offers to go on with (resumePopup.ts). Null when a run is in progress or the save keeps
 * none this pack can play.
 * @example const left = leftRun(this); if (left) this.openResume(left);
 */
export function leftRun(scene: Phaser.Scene): RunSession | null {
  if (getRun(scene)) return null;
  const ctx = getCtx(scene), saved = savedRun(ctx.progress, ctx.pack, ctx.tuning);
  return saved ? { ...saved } : null;
}

/**
 * Makes `session` (leftRun's) the run in progress again; the run hub (RunScene, started without
 * data) then sends it on to where it stands: the hub for a battle, the augment pick, or the result.
 */
export function restoreRun(scene: Phaser.Scene, session: RunSession): void {
  setRun(scene, session);
}

/**
 * Starts run `runId` with its 고정 출격 members (core party.ts fixedMembers) and then the saved
 * party (members the pack knows and who are not overheated, at most partyMax: core sortieParty)
 * and makes it the run in progress; AUTO and 2× carry over from the last run. `back` is the event
 * hub to return to after it (a hunt opened from the hub). Null (with a console warning) when the
 * run cannot start: an unknown run, an empty party, or a fixed member overheated (core hotFixed:
 * the screens send him to 과열 진정 first).
 * @example const session = beginRun(this, 'ch1_hunt1');
 */
export function beginRun(scene: Phaser.Scene, runId: string, back: EventReturn | null = null): RunSession | null {
  const ctx = getCtx(scene), prev = getRun(scene);
  const fixed = fixedMembers(ctx.pack, ctx.progress, runId, ctx.tuning.partyMax);
  const hot = hotFixed(ctx.progress, fixed, ctx.tuning);
  if (hot.length > 0) {
    console.warn(`run: cannot start '${runId}': fixed member '${hot[0]}' is overheated`);
    return null;
  }
  const party = sortieParty(ctx.progress, ctx.pack, ctx.tuning, fixed);
  let rs: RunState;
  try {
    rs = startRun(runId, party, ctx.pack, ctx.rng, ctx.tuning);
  } catch (e) {
    console.warn(`run: cannot start '${runId}': ${(e as Error).message}`);
    return null;
  }
  // AUTO and 2× as the last run of this launch left them, else as the settings remember them from
  // the save's second hunt on (critique 42).
  const start = battleStart(ctx.settings, prev ?? null, foughtBefore(ctx.progress, ctx.pack));
  const session: RunSession = { rs, ...start, dealt: {}, ...(back ? { back } : {}) };
  setRun(scene, session);
  return session;
}

/**
 * Makes a 소탕 of run `runId` by `party` the run in progress (core/sweep.ts sweepRun: already won,
 * so the result screen settles it next), with AUTO and 2× as beginRun carries them and `back` the
 * event hub to return to. Null (with a console warning) when the run cannot be swept: its record
 * lacks a medal (canSweep), a party member is overheated (the screens send him to 과열 진정 or leave
 * him out first), or sweepRun refuses the run or the party.
 * @example const session = beginSweep(this, 'ch1_hunt1', this.draft); if (session) wipeTo(this, theme, 'Result');
 */
export function beginSweep(scene: Phaser.Scene, runId: string, party: readonly string[], back: EventReturn | null = null): RunSession | null {
  const ctx = getCtx(scene), prev = getRun(scene);
  if (!canSweep(ctx.progress, ctx.pack, runId)) {
    console.warn(`run: cannot sweep '${runId}': its record lacks a medal`);
    return null;
  }
  const hot = hotFixed(ctx.progress, party, ctx.tuning);
  if (hot.length > 0) {
    console.warn(`run: cannot sweep '${runId}': '${hot[0]}' is overheated`);
    return null;
  }
  let rs: RunState;
  try {
    rs = sweepRun(runId, party, ctx.pack, ctx.tuning);
  } catch (e) {
    console.warn(`run: cannot sweep '${runId}': ${(e as Error).message}`);
    return null;
  }
  const start = battleStart(ctx.settings, prev ?? null, foughtBefore(ctx.progress, ctx.pack));
  const session: RunSession = { rs, ...start, dealt: {}, ...(back ? { back } : {}) };
  setRun(scene, session);
  return session;
}

/**
 * The run a screen opened without one plays (a test or dev address): `?run=<id>` when the pack
 * has it, else the current chapter's 출격 run, else the pack's first run; null for a pack with none.
 */
export function defaultRunId(ctx: GameCtx): string | null {
  const asked = params.get('run');
  if (asked && ctx.pack.runs[asked]) return asked;
  return sortieRun(chapterNodes(ctx.pack, ctx.progress, statsOf(ctx)))?.node.ref ?? Object.keys(ctx.pack.runs)[0] ?? null;
}

/**
 * The run in progress for a screen that needs one: the current session when its status is one
 * of `want`, else a new run of `defaultRunId` (dev entry by address). Null when neither works.
 */
export function sessionFor(scene: Phaser.Scene, want: readonly RunState['status'][]): RunSession | null {
  const s = getRun(scene);
  if (s && want.includes(s.rs.status)) return s;
  const ctx = getCtx(scene), id = defaultRunId(ctx), begun = id ? beginRun(scene, id) : null;
  // A run that opens with an augment pick, wanted past it: the first one offered is taken.
  if (begun?.rs.status !== 'pick' || want.includes('pick')) return begun;
  const rs = pickAugment(begun.rs, begun.rs.offer[0], ctx.pack), last = ctx.pack.runs[rs.runId].battles.length - 1;
  // `?battle=<n>`: a check starts at the run's n-th battle.
  const session = { ...begun, rs: { ...rs, index: Math.max(0, Math.min(last, (Number(params.get('battle')) || 1) - 1)) } };
  setRun(scene, session);
  return session;
}
