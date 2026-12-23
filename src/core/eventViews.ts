// What the season-event screens show beyond one event's nodes and rewards (events.ts): the period
// in Korean time, the dots that say something is waiting, the limited characters and scenes, and
// the list of past events (spec 2026-12-23-seasons-ranking-board §2.5). Pure: every function takes
// `now` (ctx.clock.now() in the game); Korean time is worked out with a fixed +9 h, never the
// device's time zone. No Phaser.
import { eventList, eventNodes, eventPhase, eventTime, galleryHidden, rewardViews, type EventPhase } from './events';
import type { Progress } from './progress';
import type { Condition, ContentPack, EventDef, StatBlock } from './types';

/** Korean Standard Time's offset from UTC (ms): +09:00, with no daylight saving. */
export const KST_OFFSET_MS = 9 * 3_600_000;

/** Two digits: 5 → "05". */
const two = (n: number): string => String(n).padStart(2, '0');

/** `ms` as Korean time reads it: "1월 31일 23:59". */
function kstText(ms: number): string {
  const d = new Date(ms + KST_OFFSET_MS);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

/**
 * The event's period in Korean time (KST, +09:00 whatever the device's zone), without the year:
 * "1월 1일 05:00 ~ 1월 31일 23:59". Hours are 00..23 and minutes zero-padded. '' when a time does
 * not read (eventTime NaN; eventProblems keeps such an event out of the game).
 * @example eventPeriodText({ opens: '2027-01-01T05:00:00+09:00', closes: '2027-01-31T23:59:00+09:00' }) // '1월 1일 05:00 ~ 1월 31일 23:59'
 */
export function eventPeriodText(ev: Pick<EventDef, 'opens' | 'closes'>): string {
  const opens = eventTime(ev.opens), closes = eventTime(ev.closes);
  if (Number.isNaN(opens) || Number.isNaN(closes)) return '';
  return `${kstText(opens)} ~ ${kstText(closes)}`;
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

/** The scenes and runs a chapter lists, and the ones only events list. */
function seasonContent(pack: ContentPack): { scene: (id: string) => boolean; run: (id: string) => boolean } {
  const inChapter = { scene: new Set<string>(), run: new Set<string>() };
  const inEvent = { scene: new Set<string>(), run: new Set<string>() };
  for (const ch of Object.values(pack.chapters)) {
    for (const n of ch.nodes) if (n.type === 'scene' || n.type === 'run') inChapter[n.type].add(n.ref);
  }
  for (const ev of Object.values(pack.events ?? {})) {
    for (const n of ev.nodes) if (n.type === 'scene' || n.type === 'run') inEvent[n.type].add(n.ref);
  }
  return {
    scene: (id) => inEvent.scene.has(id) && !inChapter.scene.has(id),
    run: (id) => inEvent.run.has(id) && !inChapter.run.has(id),
  };
}

/**
 * The characters a season brings to join: listed in some event's `chars`, with a `joins`
 * condition that only season content can meet — a flag that only event scenes set (by their
 * onComplete or a choice in their script), a scene only events list, or a quest only runs that
 * only events list complete. A regular character an event features (one that a chapter brings)
 * is not one, so he is never hidden when the season ends.
 */
function seasonCharacters(pack: ContentPack): Set<string> {
  const listed = new Set<string>();
  for (const ev of Object.values(pack.events ?? {})) for (const c of ev.chars ?? []) listed.add(c);
  if (listed.size === 0) return listed;
  const only = seasonContent(pack);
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
 * True when the gallery tags scene `sceneId` EVENT_LIMITED_TEXT at `now`: an event that is open or
 * in its grace days has a scene node for it. (Scenes of other events that the player has not seen
 * are not listed at all: events.ts galleryHidden.)
 * @example card.setTag(limitedScene(pack, now, entry.id) ? EVENT_LIMITED_TEXT : null);
 */
export function limitedScene(pack: ContentPack, now: number, sceneId: string): boolean {
  return Object.values(pack.events ?? {}).some((ev) => {
    const phase = eventPhase(ev, now);
    return (phase === 'open' || phase === 'grace') && ev.nodes.some((n) => n.type === 'scene' && n.ref === sceneId);
  });
}

/** An event the 지난 이벤트 list shows. */
export type PastEvent = {
  event: EventDef;
  /** 'grace': its rewards can still be claimed; 'closed': only its seen scenes replay. */
  phase: Extract<EventPhase, 'grace' | 'closed'>;
  /** Its scenes (scene nodes, each scene once) the player has seen, and how many it has. */
  seen: number;
  total: number;
};

/**
 * The events that have closed at `now`, most recently closed first (those in their grace days come
 * before the closed ones, as they closed later), each with how many of its scenes the player saw.
 * @example pastEvents(pack, p, now).map(e => `${e.event.title} · ${e.seen}/${e.total}`)
 */
export function pastEvents(pack: ContentPack, p: Progress, now: number): PastEvent[] {
  const lists = eventList(pack, now);
  const view = (event: EventDef, phase: PastEvent['phase']): PastEvent => {
    const scenes = [...new Set(event.nodes.filter((n) => n.type === 'scene').map((n) => n.ref))];
    return { event, phase, seen: scenes.filter((id) => p.seenScenes.includes(id)).length, total: scenes.length };
  };
  return [...lists.grace.map((ev) => view(ev, 'grace')), ...lists.closed.map((ev) => view(ev, 'closed'))];
}
