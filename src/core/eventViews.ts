// What the season-event screens show beyond one event's nodes and rewards (events.ts): the period
// in Korean time, the dots that say something is waiting, the limited characters and scenes, and
// the list of past events (spec 2026-12-23-season-events §2.5). Pure: every function takes
// `now` (ctx.clock.now() in the game); Korean time is worked out with a fixed +9 h, never the
// device's time zone. No Phaser.
import { eventList, eventNodes, eventPhase, eventTime, galleryHidden, nodeDone, rewardViews, seasonContent, type EventPhase } from './events';
import type { Progress } from './progress';
import type { Condition, ContentPack, EventDef, StatBlock } from './types';

/** Korean Standard Time's offset from UTC (ms): +09:00, with no daylight saving. */
export const KST_OFFSET_MS = 9 * 3_600_000;

/** Two digits: 5 → "05". */
const two = (n: number): string => String(n).padStart(2, '0');

/**
 * The year moment `ms` falls in, in Korean time (+09:00, whatever the device's zone): what
 * eventPeriodText compares to decide whether a period writes its year.
 * @example kstYear(Date.parse('2026-12-31T20:00:00Z')) // 2027 (05:00 on 1월 1일 in Korea)
 */
export const kstYear = (ms: number): number => new Date(ms + KST_OFFSET_MS).getUTCFullYear();

/** `ms` as Korean time reads it: "1월 31일 23:59", or with `year` "2027년 1월 31일 23:59". */
function kstText(ms: number, year: boolean): string {
  const d = new Date(ms + KST_OFFSET_MS);
  return `${year ? `${d.getUTCFullYear()}년 ` : ''}${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

/** When eventPeriodText writes the year: never, always, or only when it is not the year of moment `now`. */
export type PeriodYear = 'never' | 'always' | { now: number };

/**
 * The event's period in Korean time (KST, +09:00 whatever the device's zone): "1월 1일 05:00 ~ 1월
 * 31일 23:59". Hours are 00..23 and minutes zero-padded. The year goes before each end whose year
 * is not that of `year.now` (an event of another year, a rerun beside its original), on both ends
 * with 'always', on neither with 'never' (the default). '' when a time does not read (eventTime
 * NaN; eventProblems keeps such an event out of the game).
 * @example eventPeriodText({ opens: '2027-01-01T05:00:00+09:00', closes: '2027-01-31T23:59:00+09:00' }) // '1월 1일 05:00 ~ 1월 31일 23:59'
 * @example eventPeriodText(ev2027, { now: Date.parse('2028-01-05T00:00:00+09:00') }) // '2027년 1월 1일 05:00 ~ 2027년 1월 15일 05:00'
 */
export function eventPeriodText(ev: Pick<EventDef, 'opens' | 'closes'>, year: PeriodYear = 'never'): string {
  const opens = eventTime(ev.opens), closes = eventTime(ev.closes);
  if (Number.isNaN(opens) || Number.isNaN(closes)) return '';
  const writes = (ms: number): boolean => (year === 'never' ? false : year === 'always' ? true : kstYear(ms) !== kstYear(year.now));
  return `${kstText(opens, writes(opens))} ~ ${kstText(closes, writes(closes))}`;
}

/** What waits in one event: the reason for its dot. */
export type EventAttention = {
  /** Nodes the player can play now and has not finished (only while the event is open). */
  unseenOpen: number;
  /** Rewards ready to claim (while the event is open or in its grace days). */
  claimable: number;
};

/**
 * What waits in `ev` at `now`: while it is open, its nodes in state 'open' (eventNodes: playable,
 * not done; a run node whose run completes no quest is never done, so it always counts); while it
 * is open or in its grace days, its rewards in state 'ready' (rewardViews). Before and after: zero.
 * A dot shows when either is above zero.
 * @example const a = eventAttention(ev, pack, p, now, statsOf); dot.setVisible(a.unseenOpen + a.claimable > 0);
 */
export function eventAttention(
  ev: EventDef, pack: ContentPack, p: Progress, now: number, statsOf: (char: string) => StatBlock,
): EventAttention {
  const unseenOpen = eventPhase(ev, now) === 'open'
    ? eventNodes(ev, pack, p, now, statsOf).filter((n) => n.state === 'open').length
    : 0;
  const claimable = rewardViews(ev, pack, p, now, statsOf).filter((r) => r.state === 'ready').length;
  return { unseenOpen, claimable };
}

/**
 * True when the lobby's 이벤트 entry shows its dot: some open event has a node to play or a reward
 * to claim, or some event in its grace days has a reward to claim (eventAttention).
 * @example eventDot.setVisible(eventsWaiting(ctx.pack, ctx.progress, ctx.clock.now(), statsOf(ctx)));
 */
export function eventsWaiting(pack: ContentPack, p: Progress, now: number, statsOf: (char: string) => StatBlock): boolean {
  const lists = eventList(pack, now);
  return [...lists.open, ...lists.grace].some((ev) => {
    const a = eventAttention(ev, pack, p, now, statsOf);
    return a.unseenOpen + a.claimable > 0;
  });
}

/**
 * The characters a season brings to join: listed in some event's `chars`, with a `joins`
 * condition that only season content can meet — a flag that only season scenes set (by their
 * onComplete or a choice in their script), a season scene, a quest only season runs complete, or a
 * win or medals on a season run.
 * Season scenes and runs are those only events lead to, with what they chain on to (events.ts
 * seasonContent). A regular character an event features (one that a chapter brings) is not one,
 * so he is never hidden when the season ends.
 */
function seasonCharacters(pack: ContentPack): Set<string> {
  const listed = new Set<string>();
  for (const ev of Object.values(pack.events ?? {})) for (const c of ev.chars ?? []) listed.add(c);
  if (listed.size === 0) return listed;
  const season = seasonContent(pack);
  const only = { scene: (id: string): boolean => season.scenes.has(id), run: (id: string): boolean => season.runs.has(id) };
  const setters = new Map<string, string[]>();
  const sets = (flag: string, scene: string): void => {
    setters.set(flag, [...(setters.get(flag) ?? []), scene]);
  };
  for (const s of Object.values(pack.scenes)) {
    for (const f of s.onComplete.setFlags ?? []) sets(f, s.id);
    for (const line of pack.scripts[s.script] ?? []) for (const choice of line.choice ?? []) for (const f of choice.set ?? []) sets(f, s.id);
  }
  const seasonOnly = (c: Condition): boolean => {
    switch (c.kind) {
      case 'flag': {
        const by = setters.get(c.id) ?? [];
        return by.length > 0 && by.every(only.scene);
      }
      case 'sceneSeen': return only.scene(c.id);
      case 'quest': {
        const runs = Object.values(pack.runs).filter((r) => r.completesQuest === c.id).map((r) => r.id);
        return runs.length > 0 && runs.every(only.run);
      }
      // Won, or a medal earned, on a season hunt.
      case 'clear': case 'medal': return only.run(c.run);
      default: return false;
    }
  };
  const out = new Set<string>();
  for (const id of listed) if ((pack.characters[id]?.joins ?? []).some(seasonOnly)) out.add(id);
  return out;
}

/** A limited character the player has not recruited, as the lists of characters still to come show it. */
export type LimitedCharacter = {
  id: string;
  /**
   * 'limited' while an event listing him (in `chars`) is soon, open or in its grace days: shown
   * with EVENT_LIMITED_TEXT. 'hidden' once every such event is closed (a rerun brings him back).
   */
  state: 'limited' | 'hidden';
};

/**
 * The limited characters the player has not recruited (not in `p.roster`), in pack order: those a
 * season brings to join (listed in an event's `chars`, joining only through season content; a
 * regular character an event features is not one). A recruited character is never in the list.
 * @example limitedCharacters(pack, p, now).filter(c => c.state === 'limited') // the ones to tag 기간 한정
 */
export function limitedCharacters(pack: ContentPack, p: Progress, now: number): LimitedCharacter[] {
  const season = seasonCharacters(pack);
  const live = new Set<string>();
  for (const ev of Object.values(pack.events ?? {})) {
    if (eventPhase(ev, now) === 'closed') continue;
    for (const c of ev.chars ?? []) live.add(c);
  }
  return Object.keys(pack.characters)
    .filter((id) => season.has(id) && !p.roster.includes(id))
    .map((id) => ({ id, state: live.has(id) ? 'limited' : 'hidden' }));
}

/**
 * The characters event `ev` puts forward when it has no picture of its own, in the order its
 * picture tries them (ui/eventArt.ts, and the drawn stand-in after that): first the limited ones
 * it lists (a season brings them to join, as limitedCharacters counts them), then the other
 * characters it features, each group in `chars` order. Ids the pack does not have are left out.
 * Progress plays no part: the event keeps the same face once the player has recruited him.
 * @example eventFaces({ chars: ['taeho', 'minho'] }, pack) // ['minho', 'taeho'] when only minho joins through the season
 */
export function eventFaces(ev: Pick<EventDef, 'chars'>, pack: ContentPack): string[] {
  const listed = (ev.chars ?? []).filter((id) => Object.hasOwn(pack.characters, id));
  const season = seasonCharacters(pack);
  return [...listed.filter((id) => season.has(id)), ...listed.filter((id) => !season.has(id))];
}

/**
 * The characters the lists of characters still to come leave out at `now`: the limited ones whose
 * events are all closed (limitedCharacters 'hidden'). Never a recruited character.
 * @example const away = Object.keys(pack.characters).filter(id => !roster.includes(id) && !hidden.has(id));
 */
export function hiddenCharacters(pack: ContentPack, p: Progress, now: number): Set<string> {
  return new Set(limitedCharacters(pack, p, now).filter((c) => c.state === 'hidden').map((c) => c.id));
}

/** A character the lists of characters still to come show (charactersToCome). */
export type CharacterToCome = {
  id: string;
  /** True while a season brings him (limitedCharacters 'limited'): shown with EVENT_LIMITED_TEXT. */
  limited: boolean;
};

/**
 * The characters the lists of characters still to come show at `now` (the party screen's dark
 * frames): every pack character not on the roster, less the limited ones whose events are all
 * closed (hiddenCharacters), the limited ones first so a short list still shows them, the rest
 * in pack order.
 * @example charactersToCome(pack, p, now).slice(0, room) // [{ id: 'minho', limited: true }, { id: 'doyun', limited: false }, …]
 */
export function charactersToCome(pack: ContentPack, p: Progress, now: number): CharacterToCome[] {
  const season = new Map(limitedCharacters(pack, p, now).map((c) => [c.id, c.state]));
  const away = Object.keys(pack.characters)
    .filter((id) => !p.roster.includes(id) && season.get(id) !== 'hidden')
    .map((id) => ({ id, limited: season.get(id) === 'limited' }));
  return [...away.filter((c) => c.limited), ...away.filter((c) => !c.limited)];
}

/**
 * `entries` (gallery.ts galleryEntries) without the scenes the gallery leaves out at `now`
 * (events.ts galleryHidden: an event's scene the player has not seen while that event is not
 * open), in their order. The gallery, the lobby's 회상 tile and the result's newly unlocked
 * scenes all count from this.
 * @example galleryVisible(galleryEntries(pack, p, statsOf), pack, p, now).filter(e => e.state === 'new')
 */
export function galleryVisible<E extends { id: string }>(entries: readonly E[], pack: ContentPack, p: Progress, now: number): E[] {
  const hidden = galleryHidden(pack, p, now);
  return entries.filter((e) => !hidden.has(e.id));
}

/**
 * The scenes the gallery tags EVENT_LIMITED_TEXT at `now`: season scenes (events.ts
 * seasonContent: only events lead to them, directly or by a chain) with an event leading to them
 * that is open or in its grace days. A regular scene an event features is not tagged. (Season
 * scenes shut at `now` that the player has not seen are not listed at all: events.ts galleryHidden.)
 * @example const tagged = limitedScenes(pack, now); card.setTag(tagged.has(entry.id) ? EVENT_LIMITED_TEXT : null);
 */
export function limitedScenes(pack: ContentPack, now: number): Set<string> {
  const events = pack.events ?? {};
  const live = (id: string): boolean => {
    const phase = eventPhase(events[id], now);
    return phase === 'open' || phase === 'grace';
  };
  return new Set([...seasonContent(pack).scenes].filter(([, ids]) => ids.some(live)).map(([id]) => id));
}

/**
 * True when the gallery tags scene `sceneId` EVENT_LIMITED_TEXT at `now` (limitedScenes).
 * @example card.setTag(limitedScene(pack, now, entry.id) ? EVENT_LIMITED_TEXT : null);
 */
export function limitedScene(pack: ContentPack, now: number, sceneId: string): boolean {
  return limitedScenes(pack, now).has(sceneId);
}

/**
 * How much of event `ev`'s story the player has finished, counted as the hub's 이야기 tab counts it
 * (eventHub.ts tabCounts): its scene and run nodes (of the types this build knows) done — a scene
 * seen, a run whose quest is done (events.ts nodeDone) — of all of them.
 * @example storyCount(ev, pack, p) // { done: 1, total: 4 }
 */
export function storyCount(ev: Pick<EventDef, 'nodes'>, pack: ContentPack, p: Progress): { done: number; total: number } {
  const nodes = ev.nodes.filter((n) => n.type === 'scene' || n.type === 'run');
  return { done: nodes.filter((n) => nodeDone(n, pack, p)).length, total: nodes.length };
}

/** An event the 지난 이벤트 list shows. */
export type PastEvent = {
  event: EventDef;
  /** 'grace': its rewards can still be claimed; 'closed': only its seen scenes replay. */
  phase: Extract<EventPhase, 'grace' | 'closed'>;
  /** Its story nodes the player has finished, and how many it has (storyCount, as the hub's 이야기 tab counts). */
  done: number;
  total: number;
};

/**
 * The events that have closed at `now`, most recently closed first (those in their grace days come
 * before the closed ones, as they closed later), each with how much of its story the player
 * finished (storyCount).
 * @example pastEvents(pack, p, now).map(e => `${e.event.title} · 이야기 ${e.done}/${e.total}`)
 */
export function pastEvents(pack: ContentPack, p: Progress, now: number): PastEvent[] {
  const lists = eventList(pack, now);
  const view = (event: EventDef, phase: PastEvent['phase']): PastEvent => ({ event, phase, ...storyCount(event, pack, p) });
  return [...lists.grace.map((ev) => view(ev, 'grace')), ...lists.closed.map((ev) => view(ev, 'closed'))];
}
