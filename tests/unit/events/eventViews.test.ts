// Vitest: what the season-event screens show beyond one event (src/core/eventViews.ts): the period
// in Korean time, the dots, the limited characters and scenes, and the past events. Deterministic:
// every moment comes from the season fixture's own times (winter: 2027-01-01 05:00 to 2027-01-15
// 05:00, +09:00).
import { describe, expect, it } from 'vitest';
import { EVENT_GRACE_DAYS, claimReward, eventTime } from '../../../src/core/events';
import {
  KST_OFFSET_MS, charactersToCome, eventAttention, eventPeriodText, eventsWaiting, galleryVisible, hiddenCharacters, limitedCharacters,
  limitedScene, pastEvents,
} from '../../../src/core/eventViews';
import { galleryEntries } from '../../../src/core/gallery';
import { mergePacks } from '../../../src/core/packMerge';
import { completeScene, newProgress, withJoined, type Progress } from '../../../src/core/progress';
import type { ContentPack, EventDef, StatBlock } from '../../../src/core/types';
import { loadTestPack } from '../fixtures/pack';
import { loadSeasonPack } from '../fixtures/season';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const OPENS = eventTime('2027-01-01T05:00:00+09:00');
const CLOSES = eventTime('2027-01-15T05:00:00+09:00');
const GRACE_END = CLOSES + EVENT_GRACE_DAYS * DAY;
const MID = OPENS + 3 * DAY;
const IN_GRACE = CLOSES + DAY;

/** The fixture pack with the season pack installed over it. */
const seasonGame = (): ContentPack => mergePacks([loadTestPack(), loadSeasonPack()]);

/** Base stats: what a stat condition is judged on here. */
const statsOf = (pack: ContentPack) => (c: string): StatBlock =>
  pack.characters[c]?.base ?? { hp: 0, atk: 0, def: 0, spd: 0, crit: 0, reflect: 0 };

/** Progress with the scenes seen (onComplete applied) and whoever that lets join on the roster. */
function seen(pack: ContentPack, p: Progress, ...ids: string[]): Progress {
  return withJoined(ids.reduce((q, id) => completeScene(q, pack.scenes[id]), p), pack);
}

/** A copy of the fixture's event under another id and period. */
function copyOf(pack: ContentPack, id: string, opens: string, closes: string, extra: Partial<EventDef> = {}): EventDef {
  return { ...structuredClone(pack.events!.winter), id, opens, closes, ...extra };
}

describe('eventPeriodText', () => {
  it('says the fixture\'s period in Korean time, minutes and hours zero-padded', () => {
    expect(eventPeriodText(seasonGame().events!.winter)).toBe('1월 1일 05:00 ~ 1월 15일 05:00');
  });

  it('turns times given in UTC or another offset into Korean time, across a day, a month and a year', () => {
    expect(eventPeriodText({ opens: '2026-12-31T20:00:00Z', closes: '2027-01-31T14:59:00Z' })).toBe('1월 1일 05:00 ~ 1월 31일 23:59');
    expect(eventPeriodText({ opens: '2026-12-24T15:00:00Z', closes: '2027-02-28T15:30:00Z' })).toBe('12월 25일 00:00 ~ 3월 1일 00:30');
    expect(eventPeriodText({ opens: '2027-06-01T05:30:00+05:30', closes: '2027-06-02T00:00:00+09:00' })).toBe('6월 1일 09:00 ~ 6월 2일 00:00');
  });

  it('is empty when a time does not read', () => {
    expect(eventPeriodText({ opens: '2027-01-01T05:00:00', closes: '2027-01-15T05:00:00+09:00' })).toBe('');
  });

  it('uses a fixed nine-hour offset', () => {
    expect(KST_OFFSET_MS).toBe(9 * HOUR);
  });
});

describe('eventAttention and eventsWaiting', () => {
  it('counts the first scene while the event is open on a new game, and no reward yet', () => {
    // Arrange
    const pack = seasonGame();

    // Act
    const a = eventAttention(pack.events!.winter, pack, newProgress(pack), MID, statsOf(pack));

    // Assert
    expect(a).toEqual({ unseenOpen: 1, claimable: 0 });
    expect(eventsWaiting(pack, newProgress(pack), MID, statsOf(pack))).toBe(true);
  });

  it('counts the node the first scene opens and the reward it earns', () => {
    const pack = seasonGame();
    const p = seen(pack, newProgress(pack), 'winter_story_1');
    expect(eventAttention(pack.events!.winter, pack, p, MID, statsOf(pack))).toEqual({ unseenOpen: 1, claimable: 1 });
  });

  it('counts only rewards in the grace days, and nothing once they are claimed', () => {
    // Arrange
    const pack = seasonGame();
    const ev = pack.events!.winter;
    const p = seen(pack, newProgress(pack), 'winter_story_1');

    // Act
    const before = eventAttention(ev, pack, p, IN_GRACE, statsOf(pack));
    const claimed = claimReward(p, ev, 'r1', pack, IN_GRACE, statsOf(pack));
    const after = eventAttention(ev, pack, claimed, IN_GRACE, statsOf(pack));

    // Assert
    expect(before).toEqual({ unseenOpen: 0, claimable: 1 });
    expect(eventsWaiting(pack, p, IN_GRACE, statsOf(pack))).toBe(true);
    expect(after).toEqual({ unseenOpen: 0, claimable: 0 });
    expect(eventsWaiting(pack, claimed, IN_GRACE, statsOf(pack))).toBe(false);
  });

  it('counts nothing before the event opens or after its grace days', () => {
    const pack = seasonGame();
    const p = seen(pack, newProgress(pack), 'winter_story_1');
    for (const now of [OPENS - 1, GRACE_END]) {
      expect(eventAttention(pack.events!.winter, pack, p, now, statsOf(pack)), String(now)).toEqual({ unseenOpen: 0, claimable: 0 });
      expect(eventsWaiting(pack, p, now, statsOf(pack))).toBe(false);
    }
  });

  it('shows no dot for a pack without events', () => {
    const pack = loadTestPack();
    expect(eventsWaiting(pack, newProgress(pack), MID, statsOf(pack))).toBe(false);
  });
});

describe('limitedCharacters and hiddenCharacters', () => {
  it('tags the season\'s character while the event is coming, open or in its grace days, and hides him after', () => {
    // Arrange
    const pack = seasonGame();
    const p = newProgress(pack);

    // Act & Assert
    for (const now of [OPENS - DAY, MID, IN_GRACE]) {
      expect(limitedCharacters(pack, p, now), String(now)).toEqual([{ id: 'minho', state: 'limited' }]);
      expect(hiddenCharacters(pack, p, now).size).toBe(0);
    }
    expect(limitedCharacters(pack, p, GRACE_END)).toEqual([{ id: 'minho', state: 'hidden' }]);
    expect([...hiddenCharacters(pack, p, GRACE_END)]).toEqual(['minho']);
  });

  it('never lists him once recruited, even after the season', () => {
    const pack = seasonGame();
    const p = seen(pack, newProgress(pack), 'winter_story_1');
    expect(p.roster).toContain('minho');
    expect(limitedCharacters(pack, p, MID)).toEqual([]);
    expect(hiddenCharacters(pack, p, GRACE_END).size).toBe(0);
  });

  it('brings him back with a rerun that is coming', () => {
    // Arrange
    const pack = seasonGame();
    pack.events!.winter_r1 = copyOf(pack, 'winter_r1', '2027-12-01T05:00:00+09:00', '2027-12-15T05:00:00+09:00', { rerunOf: 'winter' });

    // Act
    const list = limitedCharacters(pack, newProgress(pack), eventTime('2027-11-20T05:00:00+09:00'));

    // Assert
    expect(list).toEqual([{ id: 'minho', state: 'limited' }]);
  });

  it('leaves out a regular character an event features: one a chapter scene lets join, or one who always joins', () => {
    // Arrange: sora joins by a flag the chapter's first scene sets; kai has no join condition.
    const pack = seasonGame();
    pack.characters.sora = { ...structuredClone(pack.characters.minho), id: 'sora', name: '소라', joins: [{ kind: 'flag', id: 'join_sora' }] };
    pack.scenes.ch1_intro.onComplete.setFlags = ['join_sora'];
    pack.events!.winter.chars = ['minho', 'sora', 'kai'];
    const p = newProgress(pack);

    // Act
    const list = limitedCharacters(pack, p, GRACE_END);

    // Assert
    expect(p.roster).not.toContain('sora');
    expect(list).toEqual([{ id: 'minho', state: 'hidden' }]);
  });

  it('leaves out a character whose flag a chapter scene sets too, besides the event scene', () => {
    const pack = seasonGame();
    pack.scenes.ch1_intro.onComplete.setFlags = ['join_minho'];
    expect(limitedCharacters(pack, newProgress(pack), GRACE_END)).toEqual([]);
  });

  it('counts a join flag set by a choice in an event scene\'s script, and one by a quest only an event run completes', () => {
    // Arrange
    const byChoice = seasonGame();
    byChoice.scenes.winter_story_1.onComplete = {};
    byChoice.scripts.winter_story_1 = [{ text: '갈래?', choice: [{ text: '응', goto: 1, set: ['join_minho'] }] }, { text: '좋아.', end: true }];
    const byQuest = seasonGame();
    byQuest.characters.minho.joins = [{ kind: 'quest', id: 'q_winter_hunt' }];

    // Act & Assert
    expect(limitedCharacters(byChoice, newProgress(byChoice), MID)).toEqual([{ id: 'minho', state: 'limited' }]);
    expect(limitedCharacters(byQuest, newProgress(byQuest), MID)).toEqual([{ id: 'minho', state: 'limited' }]);
  });

  it('is empty for a pack without events', () => {
    const pack = loadTestPack();
    expect(limitedCharacters(pack, newProgress(pack), MID)).toEqual([]);
  });
});

describe('charactersToCome', () => {
  it('puts the season\'s character first, tagged, while his event is coming, open or in its grace days', () => {
    // Arrange: the fixture's regular cast has all joined; give one a join flag so he is still to come.
    const pack = seasonGame();
    pack.characters.jin.joins = [{ kind: 'flag', id: 'join_jin' }];
    const p = newProgress(pack);

    // Act & Assert
    expect(p.roster).not.toContain('jin');
    for (const now of [OPENS - DAY, MID, IN_GRACE]) {
      expect(charactersToCome(pack, p, now), String(now)).toEqual([{ id: 'minho', limited: true }, { id: 'jin', limited: false }]);
    }
  });

  it('leaves him out once every event that lists him has closed, and keeps the regular ones', () => {
    const pack = seasonGame();
    pack.characters.jin.joins = [{ kind: 'flag', id: 'join_jin' }];
    expect(charactersToCome(pack, newProgress(pack), GRACE_END)).toEqual([{ id: 'jin', limited: false }]);
  });

  it('lists no one on the roster, so a recruited season character is never in it, open or closed', () => {
    const pack = seasonGame();
    const p = seen(pack, newProgress(pack), 'winter_story_1');
    for (const now of [MID, GRACE_END]) expect(charactersToCome(pack, p, now)).toEqual([]);
  });

  it('lists every character not on the roster, in pack order, for a pack without events', () => {
    const pack = loadTestPack();
    const p = { ...newProgress(pack), roster: ['kai', 'haru'] };
    expect(charactersToCome(pack, p, MID)).toEqual(['ren', 'doyun', 'jin'].map((id) => ({ id, limited: false })));
  });
});

describe('galleryVisible', () => {
  it('keeps an unseen event scene while its event is open, and leaves it out before and after', () => {
    // Arrange: everything the season's adult scene asks for.
    const pack = seasonGame();
    const p = seen(pack, newProgress(pack), 'winter_story_1', 'winter_story_2');
    const entries = galleryEntries(pack, p, statsOf(pack));

    // Act
    const ids = (now: number): string[] => galleryVisible(entries, pack, p, now).map((e) => e.id);

    // Assert
    expect(entries.map((e) => e.id)).toContain('minho_adult_1');
    expect(ids(MID)).toContain('minho_adult_1');
    for (const now of [OPENS - DAY, IN_GRACE, GRACE_END]) expect(ids(now), String(now)).not.toContain('minho_adult_1');
    expect(ids(GRACE_END)).toEqual(entries.map((e) => e.id).filter((id) => id !== 'minho_adult_1'));
  });

  it('keeps a seen event scene after its event, so it can be replayed', () => {
    const pack = seasonGame();
    const p = seen(pack, newProgress(pack), 'winter_story_1', 'winter_story_2', 'minho_adult_1');
    expect(galleryVisible(galleryEntries(pack, p, statsOf(pack)), pack, p, GRACE_END).map((e) => e.id)).toContain('minho_adult_1');
  });

  it('keeps every entry of a pack without events, in order', () => {
    const pack = loadTestPack(), p = newProgress(pack);
    const entries = galleryEntries(pack, p, statsOf(pack));
    expect(galleryVisible(entries, pack, p, MID)).toEqual(entries);
  });
});

describe('limitedScene', () => {
  it('tags an event scene while its event is open or in its grace days, and nothing else', () => {
    const pack = seasonGame();
    expect(limitedScene(pack, MID, 'minho_adult_1')).toBe(true);
    expect(limitedScene(pack, IN_GRACE, 'minho_adult_1')).toBe(true);
    expect(limitedScene(pack, OPENS - 1, 'minho_adult_1')).toBe(false);
    expect(limitedScene(pack, GRACE_END, 'minho_adult_1')).toBe(false);
    expect(limitedScene(pack, MID, 'kai_adult_1')).toBe(false);
  });
});

describe('pastEvents', () => {
  it('is empty while the only event is open', () => {
    const pack = seasonGame();
    expect(pastEvents(pack, newProgress(pack), MID)).toEqual([]);
  });

  it('lists the grace ones before the closed ones, most recently closed first, with the scenes seen', () => {
    // Arrange
    const pack = seasonGame();
    pack.events!.autumn = copyOf(pack, 'autumn', '2026-10-01T05:00:00+09:00', '2026-10-15T05:00:00+09:00');
    pack.events!.summer = copyOf(pack, 'summer', '2026-07-01T05:00:00+09:00', '2026-07-15T05:00:00+09:00');
    const p = seen(pack, newProgress(pack), 'winter_story_1');

    // Act
    const list = pastEvents(pack, p, IN_GRACE);

    // Assert
    expect(list.map((e) => [e.event.id, e.phase, e.seen, e.total])).toEqual([
      ['winter', 'grace', 1, 3], ['autumn', 'closed', 1, 3], ['summer', 'closed', 1, 3],
    ]);
  });

  it('counts a scene two nodes point at once', () => {
    const pack = seasonGame();
    pack.events!.winter.nodes.push({ id: 'n5', type: 'scene', ref: 'winter_story_1', requires: [] });
    expect(pastEvents(pack, newProgress(pack), GRACE_END).map((e) => [e.phase, e.seen, e.total])).toEqual([['closed', 0, 3]]);
  });
});
