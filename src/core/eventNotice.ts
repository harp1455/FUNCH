// The new-event notice (spec D10): once per event on a device, the lobby says a season has opened.
// The events already announced are a list of ids kept apart from the save (src/platform/
// eventsSeen.ts), so a new game or a recovered save does not announce them again. Pure: the time
// is passed in (`now`, ctx.clock.now() in the game). No Phaser.
import { eventList } from './events';
import type { ContentPack, EventDef } from './types';

/**
 * The announced ids a stored text holds: a JSON list of strings. Anything else (nothing stored, a
 * text that does not read, a list with other things in it) is read leniently: the strings it has,
 * else none. Each id once, in the stored order.
 * @example parseSeenEvents('["winter"]') // ['winter']
 */
export function parseSeenEvents(text: string | null | undefined): string[] {
  if (typeof text !== 'string') return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((v): v is string => typeof v === 'string' && v !== ''))];
}

/**
 * The text to store for the announced `ids` (parseSeenEvents reads it back).
 * @example serializeSeenEvents(['winter']) // '["winter"]'
 */
export function serializeSeenEvents(ids: readonly string[]): string {
  return JSON.stringify([...new Set(ids)]);
}

/**
 * The event the lobby announces at `now`: the open event closing soonest that is not in `seen`,
 * else null (none open, or every open one announced already). Events that are coming, in their
 * reward days or closed are never announced.
 * @example const ev = eventToAnnounce(ctx.pack, ctx.clock.now(), seen); if (ev) openNotice(ev);
 */
export function eventToAnnounce(pack: ContentPack, now: number, seen: readonly string[]): EventDef | null {
  return eventList(pack, now).open.find((ev) => !seen.includes(ev.id)) ?? null;
}
