// Vitest: the new-event notice (src/core/eventNotice.ts) and where its announced ids are kept
// (src/platform/eventsSeen.ts): which event the lobby announces at a moment, the lenient reading of
// what is stored, and that a failing store never stops it. Times from the season fixture (winter:
// 2027-01-01 05:00 to 2027-01-15 05:00, +09:00); an in-memory store, nothing real is read.
import { describe, expect, it } from 'vitest';
import { EVENT_GRACE_DAYS, eventTime } from '../../../src/core/events';
import { eventToAnnounce, parseSeenEvents, serializeSeenEvents } from '../../../src/core/eventNotice';
import { mergePacks } from '../../../src/core/packMerge';
import type { KeyValueStore } from '../../../src/core/save';
import type { ContentPack } from '../../../src/core/types';
import { EVENTS_SEEN_KEY, loadSeenEvents } from '../../../src/platform/eventsSeen';
import { loadTestPack } from '../fixtures/pack';
import { loadSeasonPack } from '../fixtures/season';

const DAY = 86_400_000;
const OPENS = eventTime('2027-01-01T05:00:00+09:00');
const CLOSES = eventTime('2027-01-15T05:00:00+09:00');
const MID = OPENS + 3 * DAY;

/** The fixture pack with the season pack installed over it. */
const seasonGame = (): ContentPack => mergePacks([loadTestPack(), loadSeasonPack()]);

/** A Map-backed store that counts its writes; `failing` makes every call reject. */
function memoryStore(initial: Record<string, string> = {}, failing = false): KeyValueStore & { data: Map<string, string>; writes: number } {
  const data = new Map(Object.entries(initial));
  const store = {
    data, writes: 0,
    async get(k: string) { if (failing) throw new Error('read failed'); return data.get(k) ?? null; },
    async set(k: string, v: string) { if (failing) throw new Error('write failed'); store.writes++; data.set(k, v); },
  };
  return store;
}

/** Lets the queued store writes run. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('eventToAnnounce', () => {
  it('announces an open event not announced yet', () => {
    expect(eventToAnnounce(seasonGame(), MID, [])?.id).toBe('winter');
  });

  it('announces nothing once it was announced, before it opens, in its reward days or after', () => {
    const pack = seasonGame();
    expect(eventToAnnounce(pack, MID, ['winter'])).toBeNull();
    expect(eventToAnnounce(pack, OPENS - DAY, [])).toBeNull();
    expect(eventToAnnounce(pack, CLOSES + DAY, [])).toBeNull();
    expect(eventToAnnounce(pack, CLOSES + (EVENT_GRACE_DAYS + 1) * DAY, [])).toBeNull();
    expect(eventToAnnounce(loadTestPack(), MID, [])).toBeNull();
  });

  it('announces the next open event once the first one was', () => {
    // Arrange
    const pack = seasonGame();
    pack.events!.spring = { ...structuredClone(pack.events!.winter), id: 'spring', closes: '2027-01-20T05:00:00+09:00' };

    // Act + Assert
    expect(eventToAnnounce(pack, MID, [])?.id).toBe('winter');
    expect(eventToAnnounce(pack, MID, ['winter'])?.id).toBe('spring');
  });
});

describe('parseSeenEvents and serializeSeenEvents', () => {
  it('reads back what it wrote, each id once', () => {
    expect(parseSeenEvents(serializeSeenEvents(['winter', 'spring', 'winter']))).toEqual(['winter', 'spring']);
  });

  it('reads nothing stored, a broken text or a non-list as none, and keeps only the strings of a list', () => {
    expect(parseSeenEvents(null)).toEqual([]);
    expect(parseSeenEvents('{broken')).toEqual([]);
    expect(parseSeenEvents('{"winter":true}')).toEqual([]);
    expect(parseSeenEvents('["winter", 3, null, ""]')).toEqual(['winter']);
  });
});

describe('loadSeenEvents', () => {
  it('reads what the store holds and stores an added id under its own key', async () => {
    // Arrange
    const store = memoryStore({ [EVENTS_SEEN_KEY]: '["autumn"]' });

    // Act
    const seen = await loadSeenEvents(store);
    seen.add('winter');
    seen.add('winter');
    await settle();

    // Assert
    expect(seen.ids()).toEqual(['autumn', 'winter']);
    expect(store.writes).toBe(1);
    expect(parseSeenEvents(store.data.get(EVENTS_SEEN_KEY))).toEqual(['autumn', 'winter']);
    expect(EVENTS_SEEN_KEY).toBe('funch.events.seen');
  });

  it('keeps working when the store cannot be read or written, and warns', async () => {
    // Arrange
    const warnings: unknown[][] = [];

    // Act
    const seen = await loadSeenEvents(memoryStore({}, true), (...a) => warnings.push(a));
    seen.add('winter');
    await settle();

    // Assert
    expect(seen.ids()).toEqual(['winter']);
    expect(warnings).toHaveLength(2);
  });
});
