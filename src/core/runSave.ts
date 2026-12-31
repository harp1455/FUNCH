// The hunt in progress, kept in the save (통합 할 일 10, critique 12; spec
// docs/superpowers/specs/2026-12-28-phone-continuity-design.md §4). The run screens write it at every
// boundary between them (the run begun, a battle ended, an augment taken or dealt again, a toggle):
// what a run left in the middle of a battle holds is the run as that battle began, so it starts again
// in front of it. finishRun (core/run.ts) takes it out in the same write that pays the run, so a run is
// never paid twice.
// It lives in the optional field Progress.run, which the save's own check (save.ts isProgress) does
// not look at: savedRun reads it here leniently, and a run it cannot use (a field of the wrong kind,
// a hunt, companion, augment or stat the booted pack does not know) is left out, never the save.
// No save version change: an older build ignores the field.
import type { Progress } from './progress';
import type { RunState } from './run';
import { effectiveStats, STAT_KEYS } from './stats';
import type { ContentPack } from './types';
import { defaultTuning, type Tuning } from './tuning';

/** Why a lost run's last battle was lost (core battleGuide LossCause), as the result's tip reads it. */
export type SavedLoss = { cause: 'big' | 'rounds' | 'worn'; auto: boolean };

/** The run in progress as the save keeps it: the run, its battle toggles, the damage dealt so far, and the event hub it goes back to. */
export type SavedRun = {
  rs: RunState;
  auto: boolean;
  fast: boolean;
  /** Damage dealt so far in this run, by character id. */
  dealt: Record<string, number>;
  /** The event hub the run was started from (scenes/eventRoute.ts EventReturn); absent for every other run. */
  back?: { eventId: string };
  /** Why the run's last battle was lost, for a run that ended lost in a battle. */
  loss?: SavedLoss;
};

type Raw = Record<string, unknown>;

const STATUSES: readonly RunState['status'][] = ['battle', 'pick', 'won', 'lost'];
const CAUSES: readonly SavedLoss['cause'][] = ['big', 'rounds', 'worn'];
const TALLY_KEYS = ['rounds', 'fallen', 'rallies', 'breaks', 'blocks'] as const;

const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isCount = (v: unknown): v is number => isNum(v) && Number.isInteger(v) && v >= 0;
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
/** A record of numbers that pass `test`, or null. */
const numRecord = (v: unknown, test: (n: number) => boolean = isNum): Record<string, number> | null =>
  isObj(v) && Object.values(v).every((n) => isNum(n) && test(n)) ? { ...(v as Record<string, number>) } : null;
/** `rec` with only the keys in `keep`. */
const only = (rec: Record<string, number>, keep: readonly string[]): Record<string, number> =>
  Object.fromEntries(Object.entries(rec).filter(([k]) => keep.includes(k)));

/**
 * `p` with the run in progress kept in it, or taken out (null). The rest of `p` is as it was.
 * @example const next = withRun(progress, { rs, auto: false, fast: false, dealt: {} });
 */
export function withRun(p: Progress, run: SavedRun | null): Progress {
  const { run: _old, ...rest } = p;
  return run === null ? rest : { ...rest, run: structuredClone(run) };
}

/**
 * The run in progress `p` keeps, read against the booted pack, or null when it keeps none or one this
 * pack cannot play: an unknown hunt, a companion or augment the pack does not have, a battle past the
 * hunt's last, a party of no one or of more than `tuning.partyMax`, or any field of the wrong kind.
 * Optional fields of the run that are missing or wrong are left out (a missing one means none, as in
 * RunState); hp, gauges, 히트 and damage of characters not in the party are dropped, and so is a body
 * companion (`bodyOf`) not in it; a carried hp above the member's max hp now (a build or content that
 * lowered it since) is brought down to it.
 * An event hub the pack does not have is dropped (the result then goes to the lobby).
 * @example const saved = savedRun(ctx.progress, ctx.pack, ctx.tuning);
 */
export function savedRun(p: Progress, pack: ContentPack, tuning: Tuning = defaultTuning): SavedRun | null {
  const raw: unknown = (p as { run?: unknown }).run;
  if (!isObj(raw) || !isObj(raw.rs)) return null;
  const r = raw.rs;
  if (typeof r.runId !== 'string' || !Object.hasOwn(pack.runs, r.runId)) return null;
  const def = pack.runs[r.runId];
  if (!STATUSES.includes(r.status as RunState['status'])) return null;
  const status = r.status as RunState['status'];
  if (!isCount(r.index) || r.index >= def.battles.length) return null;
  // Only a completed last battle can be settled as a victory. A sweep records all battles too.
  if (status === 'won' && (r.index !== def.battles.length - 1 || r.fought !== def.battles.length)) return null;
  if (r.sweep === true && status !== 'won') return null;
  if (!isStrArr(r.party) || r.party.length < 1 || r.party.length > tuning.partyMax || new Set(r.party).size !== r.party.length) return null;
  if (!r.party.every((c) => Object.hasOwn(pack.characters, c))) return null;
  const augment = (a: string): boolean => Object.hasOwn(pack.augments, a);
  if (!isStrArr(r.augments) || !r.augments.every(augment)) return null;
  if (!isStrArr(r.offer) || !r.offer.every(augment)) return null;
  if (status === 'pick' && r.offer.length === 0) return null;
  const mods = numRecord(r.mods);
  if (!mods || !Object.keys(mods).every((k) => (STAT_KEYS as readonly string[]).includes(k))) return null;
  const hp = numRecord(r.partyHp, (n) => n >= 0), ult = numRecord(r.partyUlt, (n) => n >= 0);
  if (!hp || !ult) return null;
  const party = [...r.party];
  const partyHp = only(hp, party);
  for (const c of Object.keys(partyHp)) partyHp[c] = Math.min(partyHp[c], effectiveStats(c, p, pack, mods, tuning).hp);
  const rs: RunState = {
    runId: r.runId, index: r.index, augments: [...r.augments], mods, offer: status === 'pick' ? [...r.offer] : [],
    party, partyHp, partyUlt: only(ult, party), status,
  };
  const fatigue = numRecord(r.fatigue, (n) => n >= 0);
  if (fatigue) rs.fatigue = only(fatigue, party);
  if (isCount(r.fought)) rs.fought = r.fought;
  if (isObj(r.tally) && TALLY_KEYS.every((k) => isCount((r.tally as Raw)[k]))) {
    const t = r.tally as Record<(typeof TALLY_KEYS)[number], number>;
    rs.tally = { rounds: t.rounds, fallen: t.fallen, rallies: t.rallies, breaks: t.breaks, blocks: t.blocks };
  }
  if (isCount(r.rerolls)) rs.rerolls = r.rerolls;
  if (typeof r.bodyOf === 'string' && party.includes(r.bodyOf)) rs.bodyOf = r.bodyOf;
  if (r.sweep === true) rs.sweep = true;
  const dealt = numRecord(raw.dealt, (n) => n >= 0);
  const out: SavedRun = { rs, auto: raw.auto === true, fast: raw.fast === true, dealt: dealt ? only(dealt, party) : {} };
  const back = raw.back;
  if (isObj(back) && typeof back.eventId === 'string' && back.eventId !== '' && Object.hasOwn(pack.events ?? {}, back.eventId)) out.back = { eventId: back.eventId };
  const loss = raw.loss;
  if (status === 'lost' && isObj(loss) && CAUSES.includes(loss.cause as SavedLoss['cause'])) out.loss = { cause: loss.cause as SavedLoss['cause'], auto: loss.auto === true };
  return out;
}
