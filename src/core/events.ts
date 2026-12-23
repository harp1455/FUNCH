// Season events (spec 2026-12-23-seasons-ranking-board §2): when an event is open, its story nodes
// and rewards as the event hub shows them, claiming rewards, the time-left line, the gallery's
// hidden scenes, and the checks that keep a bad event out of the game without rejecting its pack.
// Pure: every function takes `now` (ms since the epoch) and works on durations, never on the
// device's wall clock or time zone. No Phaser, and nothing that reads the md scripts, so the
// ranking server can bundle it.
import type { NodeState, NodeView } from './chapter';
import { evaluate } from './conditions';
import { ART_NAME } from './distribution';
import { describeCondition, runTitle, sceneTitle, type ConditionView } from './labels';
import { conditionChecker } from './packCheck';
import type { Progress } from './progress';
import type { Tuning } from './tuning';
import type { Condition, ContentPack, EventDef, EventReward, StatBlock } from './types';

/** Days after an event closes in which its rewards can still be claimed (the 'grace' phase). */
export const EVENT_GRACE_DAYS = 7;

/** The most characters a reward's or a ranking's title may have (string length). */
export const EVENT_TITLE_MAX = 12;

/** The most ranking tries a day an event may give. */
export const EVENT_ATTEMPTS_MAX = 10;

/** What a node says when only the event's period keeps it shut. */
export const EVENT_LIMITED_TEXT = '기간 한정';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const GRACE_MS = EVENT_GRACE_DAYS * DAY_MS;

/** Where an event stands at a moment: before it, during it, the reward days after it, or over. */
export type EventPhase = 'soon' | 'open' | 'grace' | 'closed';

/** An ISO 8601 date-time with seconds optional and an explicit `Z` or `±hh:mm` offset. */
const ISO_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-](\d{2}):(\d{2}))$/;

const isLeap = (y: number): boolean => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
const daysIn = (y: number, m: number): number => [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];

/**
 * The moment an event time names, in ms since the epoch; NaN unless it is an ISO 8601 date-time
 * with an explicit offset or `Z` and a real calendar date (no 2027-02-30, no 24:00). A time
 * without an offset would mean a different moment on every device, so it is refused.
 * @example eventTime('2027-01-01T05:00:00+09:00') // 1798747200000
 */
export function eventTime(iso: unknown): number {
  if (typeof iso !== 'string') return NaN;
  const m = ISO_TIME.exec(iso);
  if (!m) return NaN;
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number);
  const s = Number(m[6] ?? 0), oh = Number(m[7] ?? 0), om = Number(m[8] ?? 0);
  if (mo < 1 || mo > 12 || d < 1 || d > daysIn(y, mo) || h > 23 || mi > 59 || s > 59 || oh > 23 || om > 59) return NaN;
  return Date.parse(iso);
}

/**
 * Where `ev` stands at `now`: 'soon' before `opens`, 'open' from `opens` up to (not at) `closes`,
 * 'grace' from `closes` for EVENT_GRACE_DAYS (rewards only), then 'closed'. An event whose times
 * do not read (eventTime NaN) is 'closed'.
 * @example eventPhase(ev, eventTime(ev.opens)) // 'open'
 */
export function eventPhase(ev: Pick<EventDef, 'opens' | 'closes'>, now: number): EventPhase {
  const opens = eventTime(ev.opens), closes = eventTime(ev.closes);
  if (Number.isNaN(opens) || Number.isNaN(closes)) return 'closed';
  if (now < opens) return 'soon';
  if (now < closes) return 'open';
  if (now < closes + GRACE_MS) return 'grace';
  return 'closed';
}

/** A pack's events by phase (eventList). */
export type EventLists = { open: EventDef[]; soon: EventDef[]; grace: EventDef[]; closed: EventDef[] };

/** A time as a sort key: one that does not read sorts as the earliest. */
const timeKey = (iso: string): number => {
  const t = eventTime(iso);
  return Number.isNaN(t) ? -Infinity : t;
};
const byTime = (key: (ev: EventDef) => number, dir: 1 | -1) => (a: EventDef, b: EventDef): number => {
  const x = key(a), y = key(b);
  return x === y ? 0 : (x < y ? -1 : 1) * dir;
};

/**
 * The pack's events at `now`, by phase: open ones closing soonest first, coming ones opening
 * soonest first, grace and closed ones most recently closed first. Ties keep pack order.
 * @example eventList(pack, now).open[0] // the open event that closes first
 */
export function eventList(pack: ContentPack, now: number): EventLists {
  const out: EventLists = { open: [], soon: [], grace: [], closed: [] };
  for (const ev of Object.values(pack.events ?? {})) out[eventPhase(ev, now)].push(ev);
  out.open.sort(byTime((ev) => timeKey(ev.closes), 1));
  out.soon.sort(byTime((ev) => timeKey(ev.opens), 1));
  out.grace.sort(byTime((ev) => timeKey(ev.closes), -1));
  out.closed.sort(byTime((ev) => timeKey(ev.closes), -1));
  return out;
}

/**
 * The event the lobby's banner shows: the open event closing soonest, else the most recently
 * closed one still in its grace days, else null.
 * @example const ev = bannerEvent(pack, now); if (ev) showBanner(ev.title, timeLeftText(ev, now));
 */
export function bannerEvent(pack: ContentPack, now: number): EventDef | null {
  const lists = eventList(pack, now);
  return lists.open[0] ?? lists.grace[0] ?? null;
}

/**
 * One event node as the event hub lists it: chapter.ts NodeView, plus whether only the event's
 * period lets the player play it (`limited`: every node but a scene already seen, which stays
 * open for replay after the event).
 */
export type EventNodeView = NodeView & { limited: boolean };

/**
 * The event's nodes as the hub lists them, in order. While the event is open they are judged as
 * chapterNodes judges a chapter's: a seen scene or a run whose quest is done is 'done', else
 * 'open' when the node's `requires` plus a scene's own are met, else 'locked'. At any other time
 * a seen scene is 'open' (a replay) and every other node 'locked', with the one condition
 * EVENT_LIMITED_TEXT. A node type this build does not know is left out (a newer pack's).
 * @example eventNodes(ev, pack, progress, now, c => effectiveStats(c, progress, pack))
 */
export function eventNodes(
  ev: EventDef, pack: ContentPack, p: Progress, now: number, statsOf: (char: string) => StatBlock,
): EventNodeView[] {
  const open = eventPhase(ev, now) === 'open';
  return ev.nodes.filter((n) => n.type === 'scene' || n.type === 'run').map((n) => {
    const scene = n.type === 'scene' ? pack.scenes[n.ref] : undefined;
    const conds: Condition[] = [...n.requires, ...(scene?.requires ?? [])];
    const seen = n.type === 'scene' && p.seenScenes.includes(n.ref);
    const quest = n.type === 'run' ? pack.runs[n.ref]?.completesQuest : undefined;
    const done = seen || (quest !== undefined && p.questsDone.includes(quest));
    const describe = (): ConditionView[] => conds.map((c) => describeCondition(c, pack, p, statsOf));
    let state: NodeState, conditions: ConditionView[];
    if (open) {
      state = done ? 'done' : evaluate(conds, p, statsOf).ok ? 'open' : 'locked';
      conditions = describe();
    } else if (seen) {
      state = 'open';
      conditions = describe();
    } else {
      state = 'locked';
      conditions = [{ text: EVENT_LIMITED_TEXT, met: false }];
    }
    const kind = n.type === 'run' ? '토벌' : scene?.kind === 'adult' ? '회상' : '이야기';
    const title = n.title ?? (n.type === 'run' ? runTitle(pack, n.ref) : sceneTitle(pack, n.ref));
    return { id: n.id, type: n.type, ref: n.ref, kind, title, state, conditions, limited: !seen };
  });
}

/**
 * The save's key for a claimed reward: "<eventId>:<rewardId>". claimReward passes the original
 * event's id for a rerun, so the original and every rerun of it share one record.
 * @example claimKey('winter', 'r1') // 'winter:r1'
 */
export function claimKey(eventId: string, rewardId: string): string {
  return `${eventId}:${rewardId}`;
}

/**
 * The event id `ev`'s claims are saved under: the original's (`rerunOf`) for a rerun, else its own.
 * eventProblems refuses a rerunOf that names another rerun, so this is one step, never a chain.
 */
const claimRoot = (ev: Pick<EventDef, 'id' | 'rerunOf'>): string => ev.rerunOf ?? ev.id;

/**
 * True when the player has claimed reward `rewardId` of `ev` in the original event or in any rerun
 * of it: the save holds "<original>:<rewardId>" (where claimReward saves every claim of the
 * family) or "<ev.id>:<rewardId>".
 * @example rewardClaimed(progress, rerun, 'r1') // true when 'winter:r1' was claimed in the first run or a rerun
 */
export function rewardClaimed(p: Progress, ev: Pick<EventDef, 'id' | 'rerunOf'>, rewardId: string): boolean {
  const claims = p.eventClaims ?? [];
  return claims.includes(claimKey(claimRoot(ev), rewardId)) || claims.includes(claimKey(ev.id, rewardId));
}

/** A reward's state: claimed, claimable now, waiting on its conditions (or on the event to open), or past its days. */
export type RewardState = 'claimed' | 'ready' | 'locked' | 'expired';

/** One reward as the hub's reward tab lists it. */
export type RewardView = {
  id: string;
  text: string;
  currency?: number;
  title?: string;
  state: RewardState;
  /** The reward's conditions in data order, met or not. */
  conditions: ConditionView[];
};

/**
 * The event's rewards at `now`, in order. A claimed one (rewardClaimed) is 'claimed'; otherwise,
 * while the event is open or in its grace days, 'ready' when its conditions are met, else
 * 'locked'; before the event 'locked'; after the grace days 'expired'.
 * @example rewardViews(ev, pack, progress, now, statsOf).filter(r => r.state === 'ready')
 */
export function rewardViews(
  ev: EventDef, pack: ContentPack, p: Progress, now: number, statsOf: (char: string) => StatBlock,
): RewardView[] {
  const phase = eventPhase(ev, now);
  const claimable = phase === 'open' || phase === 'grace';
  return (ev.rewards ?? []).map((r) => {
    const state: RewardState = rewardClaimed(p, ev, r.id)
      ? 'claimed'
      : phase === 'closed' ? 'expired'
      : claimable && evaluate(r.requires, p, statsOf).ok ? 'ready' : 'locked';
    return {
      id: r.id, text: r.text,
      ...(r.currency !== undefined ? { currency: r.currency } : {}),
      ...(r.title !== undefined ? { title: r.title } : {}),
      state,
      conditions: r.requires.map((c) => describeCondition(c, pack, p, statsOf)),
    };
  });
}

/**
 * Progress after claiming reward `rewardId` of `ev`: its currency added, its claim key appended to
 * `eventClaims` (under the original event's id for a rerun, so neither the original, in its grace
 * days, nor any other rerun pays it again), its title appended to `titles` unless already there.
 * Throws an Error when the event has no such reward or it is not 'ready' (rewardViews). `p` is not
 * mutated.
 * @example commitProgress(this, claimReward(progress, ev, 'r1', pack, now, statsOf))
 */
export function claimReward(
  p: Progress, ev: EventDef, rewardId: string, pack: ContentPack, now: number, statsOf: (char: string) => StatBlock,
): Progress {
  const reward: EventReward | undefined = (ev.rewards ?? []).find((r) => r.id === rewardId);
  if (!reward) throw new Error(`claimReward: event '${ev.id}' has no reward '${rewardId}'`);
  const state = rewardViews(ev, pack, p, now, statsOf).find((v) => v.id === rewardId)!.state;
  if (state !== 'ready') throw new Error(`claimReward: reward '${claimKey(ev.id, rewardId)}' is ${state}, not ready`);
  const out: Progress = {
    ...p,
    currency: p.currency + (reward.currency ?? 0),
    eventClaims: [...(p.eventClaims ?? []), claimKey(claimRoot(ev), rewardId)],
  };
  const titles = p.titles ?? [];
  if (reward.title !== undefined) out.titles = titles.includes(reward.title) ? [...titles] : [...titles, reward.title];
  return out;
}

/**
 * Claims every reward of `ev` that is 'ready', in order: the progress after them and the ids of
 * the rewards claimed. Nothing ready: `p` itself and []. `p` is not mutated.
 * @example const { progress, claimed } = claimAll(p, ev, pack, now, statsOf);
 */
export function claimAll(
  p: Progress, ev: EventDef, pack: ContentPack, now: number, statsOf: (char: string) => StatBlock,
): { progress: Progress; claimed: string[] } {
  let progress = p;
  const claimed: string[] = [];
  for (const r of ev.rewards ?? []) {
    const view = rewardViews(ev, pack, progress, now, statsOf).find((v) => v.id === r.id);
    if (view?.state !== 'ready') continue;
    progress = claimReward(progress, ev, r.id, pack, now, statsOf);
    claimed.push(r.id);
  }
  return { progress, claimed };
}

/** Whole days in `ms`, rounded down: D-N always means at least N days, so 25 h is D-1, never D-2. */
const wholeDays = (ms: number): number => Math.floor(ms / DAY_MS);

/** `left` ms as the open phase says it: "D-12" from a day, "13시간 남음" under a day, "곧 종료" under an hour. */
const leftText = (left: number): string => {
  if (left < HOUR_MS) return '곧 종료';
  if (left < DAY_MS) return `${Math.floor(left / HOUR_MS)}시간 남음`;
  return `D-${wholeDays(left)}`;
};

/**
 * How long is left, in Korean, from durations alone; days and hours are whole and rounded down.
 * Open: "D-12" from a day left (24 to 47 h is "D-1"), "13시간 남음" under a day, "곧 종료" under
 * an hour. Coming: "시작 D-2" from a day before, "곧 시작" under a day. Grace: the open phase's
 * words for the claim days left after "보상 받기" ("보상 받기 D-3", "보상 받기 5시간 남음",
 * "보상 받기 곧 종료"). Closed: "종료".
 * @example timeLeftText(ev, eventTime(ev.closes) - 13.5 * 3_600_000) // '13시간 남음'
 */
export function timeLeftText(ev: Pick<EventDef, 'opens' | 'closes'>, now: number): string {
  const opens = eventTime(ev.opens), closes = eventTime(ev.closes);
  switch (eventPhase(ev, now)) {
    case 'open': return leftText(closes - now);
    case 'soon': {
      const left = opens - now;
      return left < DAY_MS ? '곧 시작' : `시작 D-${wholeDays(left)}`;
    }
    case 'grace': return `보상 받기 ${leftText(closes + GRACE_MS - now)}`;
    case 'closed': return '종료';
  }
}

/**
 * The scenes the gallery leaves out at `now` (gallery.ts lists scenes by SceneDef id): those a
 * scene node of an event that is not open points at, which the player has not seen. A scene that
 * an open event also lists (a rerun) stays in.
 * @example galleryEntries(pack, p, statsOf).filter(e => !galleryHidden(pack, p, now).has(e.id))
 */
export function galleryHidden(pack: ContentPack, p: Progress, now: number): Set<string> {
  const inOpen = new Set<string>(), shut = new Set<string>();
  for (const ev of Object.values(pack.events ?? {})) {
    const into = eventPhase(ev, now) === 'open' ? inOpen : shut;
    for (const n of ev.nodes) if (n.type === 'scene') into.add(n.ref);
  }
  const hidden = new Set<string>();
  for (const id of shut) if (!inOpen.has(id) && !p.seenScenes.includes(id)) hidden.add(id);
  return hidden;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isWholeIn = (v: unknown, min: number, max: number): boolean => Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max;
/** A reward's or a ranking's title: 1..EVENT_TITLE_MAX characters, not only spaces. */
const isTitle = (v: unknown): boolean => isText(v) && v.length <= EVENT_TITLE_MAX;
const isCondList = (v: unknown): v is Condition[] => Array.isArray(v) && v.every((c) => isObj(c) && typeof c.kind === 'string');

/**
 * Why the game would leave event `ev` out (spec §2.1); empty means it is good. `key` is its key in
 * `pack.events`, which its id must equal. Checks: id, title (text), times (eventTime, opens before
 * closes), node ids (unique) and refs (a scene or a run of `pack`), `art` (a picture name,
 * distribution.ts ART_NAME), `chars` (characters of `pack`), rewards (unique ids, text, currency a
 * whole number 0 or more, title 1..EVENT_TITLE_MAX), the ranking (a run of `pack` with a `par`,
 * attempts 1..EVENT_ATTEMPTS_MAX, level 1..levelMax, title), `rerunOf` (an id, and not that of an
 * event in `pack` that is itself a rerun: claims are saved under the original's id) and every
 * `requires` (as validatePack checks conditions, packCheck.ts). Unknown fields, and nodes of a
 * type this build does not know (eventNodes skips them), are not problems. Messages are `events.<id>.<field>: <problem>` and
 * name ids, never an event's text.
 * @example eventProblems(pack.events.winter, pack, tuning, 'winter') // []
 */
export function eventProblems(ev: unknown, pack: ContentPack, tuning: Pick<Tuning, 'levelMax'>, key?: string): string[] {
  const at = key ?? (isObj(ev) && typeof ev.id === 'string' ? ev.id : '?');
  const w = `events.${at}`;
  if (!isObj(ev)) return [`${w}: not an event`];
  const errs: string[] = [];
  const check = conditionChecker(pack);
  const conds = (where: string, v: unknown): void => {
    if (!isCondList(v)) errs.push(`${where}.requires: not a list of conditions`);
    else errs.push(...check(`${where}.requires`, v));
  };
  const has = (set: Record<string, unknown>, ref: unknown): boolean => typeof ref === 'string' && Object.hasOwn(set, ref);
  /** Each entry's place: `<list>.<id>`, or `<list>.<index>` when it has no id. */
  const place = (list: string, e: unknown, i: number): string => `${w}.${list}.${isObj(e) && typeof e.id === 'string' && e.id !== '' ? e.id : i}`;
  const ids = (where: string, e: Obj, seen: Set<string>): void => {
    if (!isText(e.id)) errs.push(`${where}.id: not text`);
    else if (seen.has(e.id)) errs.push(`${where}.id: used twice`);
    else seen.add(e.id);
  };

  if (!isText(ev.id)) errs.push(`${w}.id: not text`);
  else if (key !== undefined && ev.id !== key) errs.push(`${w}.id: not '${key}'`);
  if (!isText(ev.title)) errs.push(`${w}.title: not a text`);
  if (ev.text !== undefined && typeof ev.text !== 'string') errs.push(`${w}.text: not a text`);
  const opens = eventTime(ev.opens), closes = eventTime(ev.closes);
  if (Number.isNaN(opens)) errs.push(`${w}.opens: not an ISO 8601 time with an offset`);
  if (Number.isNaN(closes)) errs.push(`${w}.closes: not an ISO 8601 time with an offset`);
  if (!Number.isNaN(opens) && !Number.isNaN(closes) && !(opens < closes)) errs.push(`${w}.closes: not after opens`);
  if (ev.art !== undefined && !(typeof ev.art === 'string' && ART_NAME.test(ev.art))) errs.push(`${w}.art: not a picture name`);
  if (ev.chars !== undefined) {
    if (!Array.isArray(ev.chars)) errs.push(`${w}.chars: not a list`);
    else for (const c of ev.chars) if (!has(pack.characters, c)) errs.push(`${w}.chars: unknown character '${String(c)}'`);
  }
  if (ev.rerunOf !== undefined) {
    if (!isText(ev.rerunOf)) errs.push(`${w}.rerunOf: not an event id`);
    else {
      // A rerun of a rerun would save its claims under the middle event's id, where neither the
      // original nor its other reruns look (claimRoot). An original the pack no longer has is fine,
      // and so is one whose rerunOf names itself (its claims are saved under that same id).
      const of: unknown = isObj(pack.events) && Object.hasOwn(pack.events, ev.rerunOf) ? pack.events[ev.rerunOf] : undefined;
      if (isObj(of) && isText(of.rerunOf) && of.rerunOf !== ev.rerunOf) {
        errs.push(`${w}.rerunOf: '${ev.rerunOf}' is a rerun of '${of.rerunOf}'; name the original`);
      }
    }
  }

  if (!Array.isArray(ev.nodes)) errs.push(`${w}.nodes: not a list`);
  else {
    const seen = new Set<string>();
    ev.nodes.forEach((n: unknown, i) => {
      const nw = place('nodes', n, i);
      if (!isObj(n)) return void errs.push(`${nw}: not a node`);
      ids(nw, n, seen);
      // Another type is a newer build's node: eventNodes skips it, so nothing else is asked of it.
      if (n.type !== 'scene' && n.type !== 'run') return;
      if (n.type === 'scene' && !has(pack.scenes, n.ref)) errs.push(`${nw}.ref: unknown scene '${String(n.ref)}'`);
      if (n.type === 'run' && !has(pack.runs, n.ref)) errs.push(`${nw}.ref: unknown run '${String(n.ref)}'`);
      if (n.title !== undefined && typeof n.title !== 'string') errs.push(`${nw}.title: not a text`);
      conds(nw, n.requires);
    });
  }

  if (ev.rewards !== undefined) {
    if (!Array.isArray(ev.rewards)) errs.push(`${w}.rewards: not a list`);
    else {
      const seen = new Set<string>();
      ev.rewards.forEach((r: unknown, i) => {
        const rw = place('rewards', r, i);
        if (!isObj(r)) return void errs.push(`${rw}: not a reward`);
        ids(rw, r, seen);
        if (!isText(r.text)) errs.push(`${rw}.text: not a text`);
        if (r.currency !== undefined && !isWholeIn(r.currency, 0, Number.MAX_SAFE_INTEGER)) errs.push(`${rw}.currency: not a whole number 0 or more`);
        if (r.title !== undefined && !isTitle(r.title)) errs.push(`${rw}.title: not 1 to ${EVENT_TITLE_MAX} characters`);
        conds(rw, r.requires);
      });
    }
  }

  if (ev.ranking !== undefined) {
    const r = ev.ranking, rw = `${w}.ranking`;
    if (!isObj(r)) errs.push(`${rw}: not a ranking`);
    else {
      if (!has(pack.runs, r.run)) errs.push(`${rw}.run: unknown run '${String(r.run)}'`);
      else if (!isWholeIn(pack.runs[r.run as string].par, 1, Number.MAX_SAFE_INTEGER)) errs.push(`${rw}.run: run '${String(r.run)}' has no par`);
      if (!isWholeIn(r.attempts, 1, EVENT_ATTEMPTS_MAX)) errs.push(`${rw}.attempts: not a whole number 1 to ${EVENT_ATTEMPTS_MAX}`);
      if (!isWholeIn(r.level, 1, tuning.levelMax)) errs.push(`${rw}.level: not a whole number 1 to ${tuning.levelMax}`);
      if (r.title !== undefined && !isTitle(r.title)) errs.push(`${rw}.title: not 1 to ${EVENT_TITLE_MAX} characters`);
    }
  }
  return errs;
}

/**
 * `pack` without the events that have problems (eventProblems), and those problems as warnings.
 * The rest of the pack is untouched (its other checks are validatePack's), so one bad event never
 * costs the player the whole pack. `events` that is not a set of events by id is emptied. Nothing
 * dropped: `pack` itself. `pack` is not mutated.
 * @example const { pack, warnings } = dropBadEvents(merged, tuning); if (warnings.length) console.warn(warnings);
 */
export function dropBadEvents(pack: ContentPack, tuning: Pick<Tuning, 'levelMax'>): { pack: ContentPack; warnings: string[] } {
  const events: unknown = pack.events;
  if (events === undefined) return { pack, warnings: [] };
  if (!isObj(events)) return { pack: { ...pack, events: {} }, warnings: ['events: not a set of events by id; none are used'] };
  const kept: Record<string, EventDef> = {};
  const warnings: string[] = [];
  for (const [key, ev] of Object.entries(events)) {
    const problems = eventProblems(ev, pack, tuning, key);
    if (problems.length === 0) kept[key] = ev as EventDef;
    else warnings.push(...problems);
  }
  return warnings.length === 0 ? { pack, warnings } : { pack: { ...pack, events: kept }, warnings };
}
