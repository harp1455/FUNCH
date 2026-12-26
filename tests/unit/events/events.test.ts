// Vitest: season events (src/core/events.ts, spec 2026-12-23-season-events §2.1-§2.2):
// phases and their boundaries, the hub's lists, nodes and rewards, claiming (with reruns), the
// time-left line, the gallery's hidden scenes, and the checks that drop only a bad event.
// Deterministic: every moment is computed from the fixture's own times.
import { describe, expect, it } from 'vitest';
import {
  EVENT_GRACE_DAYS, EVENT_SHUT_TEXT, bannerEvent, claimAll, claimKey, claimReward, dropBadEvents,
  eventList, eventNodes, eventPhase, eventProblems, eventTime, galleryHidden, nodeDone, rewardClaimed, rewardViews,
  seasonContent, seasonShut, timeLeftText,
} from '../../../src/core/events';
import { mergePacks } from '../../../src/core/packMerge';
import { completeScene, newProgress, type Progress } from '../../../src/core/progress';
import type { ContentPack, EventDef, StatBlock } from '../../../src/core/types';
import { loadTestPack } from '../fixtures/pack';
import { loadSeasonPack } from '../fixtures/season';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const OPENS_ISO = '2027-01-01T05:00:00+09:00';
const CLOSES_ISO = '2027-01-15T05:00:00+09:00';
const OPENS = eventTime(OPENS_ISO);
const CLOSES = eventTime(CLOSES_ISO);
const GRACE_END = CLOSES + EVENT_GRACE_DAYS * DAY;
const MID = OPENS + 3 * DAY;

/** The fixture pack with the season pack installed over it. */
function seasonGame(): ContentPack {
  return mergePacks([loadTestPack(), loadSeasonPack()]);
}

/** A new game on `pack`. */
const fresh = (pack: ContentPack): Progress => newProgress(pack);

/** Base stats: what a stat condition is judged on here. */
const statsOf = (pack: ContentPack) => (c: string): StatBlock =>
  pack.characters[c]?.base ?? { hp: 0, atk: 0, def: 0, spd: 0, crit: 0, reflect: 0 };

/** Progress with the scenes seen (their onComplete applied, as the story screen does). */
function seen(pack: ContentPack, p: Progress, ...ids: string[]): Progress {
  return ids.reduce((q, id) => completeScene(q, pack.scenes[id]), p);
}

/** Progress with the quests done. */
const withQuests = (p: Progress, ...ids: string[]): Progress => ({ ...p, questsDone: [...p.questsDone, ...ids] });

/** A plain event over the season pack's scenes, `days` long from `opens`. */
function plainEvent(id: string, opens: string, closes: string, extra: Partial<EventDef> = {}): EventDef {
  return { id, title: `${id} 이벤트`, opens, closes, nodes: [{ id: 'n1', type: 'scene', ref: 'winter_story_1', requires: [] }], ...extra };
}

/** The season game with `events` instead of the fixture's. */
function withEvents(...events: EventDef[]): ContentPack {
  const pack = seasonGame();
  pack.events = Object.fromEntries(events.map((e) => [e.id, e]));
  return pack;
}

describe('eventTime', () => {
  it('reads a +09:00 time and the same moment in Z as one moment', () => {
    expect(eventTime('2027-01-01T05:00:00+09:00')).toBe(eventTime('2026-12-31T20:00:00Z'));
    expect(eventTime('2027-01-01T05:00+09:00')).toBe(eventTime('2027-01-01T05:00:00.000+09:00'));
  });

  it('is NaN for a time without an offset, a date only, a day the month lacks, 24:00 or no text', () => {
    for (const bad of ['2027-01-01T05:00:00', '2027-01-01', '2027-02-30T05:00:00+09:00', '2027-01-01T24:00:00Z', '2027-01-01T05:00:00+9:00', 'soon', 1798747200000, undefined]) {
      expect(eventTime(bad), String(bad)).toBeNaN();
    }
    expect(eventTime('2028-02-29T05:00:00+09:00')).not.toBeNaN();
  });
});

describe('eventPhase', () => {
  const ev = plainEvent('e', OPENS_ISO, CLOSES_ISO);

  it('is soon until opens, and open exactly at opens', () => {
    expect(eventPhase(ev, OPENS - 1)).toBe('soon');
    expect(eventPhase(ev, OPENS)).toBe('open');
  });

  it('is open until closes, and grace exactly at closes', () => {
    expect(eventPhase(ev, CLOSES - 1)).toBe('open');
    expect(eventPhase(ev, CLOSES)).toBe('grace');
  });

  it('is grace for 7 days after closes, and closed exactly at closes + 7 days', () => {
    expect(eventPhase(ev, GRACE_END - 1)).toBe('grace');
    expect(eventPhase(ev, GRACE_END)).toBe('closed');
  });

  it('is closed when its times do not read', () => {
    expect(eventPhase(plainEvent('e', '2027-01-01T05:00:00', CLOSES_ISO), MID)).toBe('closed');
  });
});

describe('eventList and bannerEvent', () => {
  // At MID (2027-01-04 05:00 +09:00):
  const openLate = plainEvent('openLate', '2027-01-01T05:00:00+09:00', '2027-01-20T05:00:00+09:00');
  const openSoon = plainEvent('openSoon', '2027-01-02T05:00:00+09:00', '2027-01-10T05:00:00+09:00');
  const soonLate = plainEvent('soonLate', '2027-02-01T05:00:00+09:00', '2027-02-10T05:00:00+09:00');
  const soonFirst = plainEvent('soonFirst', '2027-01-05T05:00:00+09:00', '2027-01-08T05:00:00+09:00');
  const graceOld = plainEvent('graceOld', '2026-12-20T05:00:00+09:00', '2026-12-29T05:00:00+09:00');
  const graceNew = plainEvent('graceNew', '2026-12-25T05:00:00+09:00', '2027-01-02T05:00:00+09:00');
  const closedOld = plainEvent('closedOld', '2026-10-01T05:00:00+09:00', '2026-10-10T05:00:00+09:00');
  const closedNew = plainEvent('closedNew', '2026-11-01T05:00:00+09:00', '2026-11-10T05:00:00+09:00');

  it('puts each event in its phase: open by soonest close, soon by soonest open, the rest most recent first', () => {
    // Arrange
    const pack = withEvents(closedOld, openLate, soonLate, graceOld, closedNew, openSoon, graceNew, soonFirst);

    // Act
    const lists = eventList(pack, MID);

    // Assert
    const ids = (evs: EventDef[]) => evs.map((e) => e.id);
    expect(ids(lists.open)).toEqual(['openSoon', 'openLate']);
    expect(ids(lists.soon)).toEqual(['soonFirst', 'soonLate']);
    expect(ids(lists.grace)).toEqual(['graceNew', 'graceOld']);
    expect(ids(lists.closed)).toEqual(['closedNew', 'closedOld']);
  });

  it('keeps pack order between events that close at the same moment', () => {
    const a = plainEvent('a', OPENS_ISO, CLOSES_ISO), b = plainEvent('b', OPENS_ISO, CLOSES_ISO);
    expect(eventList(withEvents(b, a), MID).open.map((e) => e.id)).toEqual(['b', 'a']);
  });

  it('is four empty lists for a pack without events', () => {
    expect(eventList(loadTestPack(), MID)).toEqual({ open: [], soon: [], grace: [], closed: [] });
  });

  it('shows the open event closing soonest on the banner, else the latest grace one, else none', () => {
    expect(bannerEvent(withEvents(openLate, openSoon, graceNew), MID)?.id).toBe('openSoon');
    expect(bannerEvent(withEvents(graceOld, graceNew, soonFirst), MID)?.id).toBe('graceNew');
    expect(bannerEvent(withEvents(soonFirst, closedNew), MID)).toBeNull();
    expect(bannerEvent(loadTestPack(), MID)).toBeNull();
  });
});

describe('eventNodes', () => {
  it('judges nodes by their conditions while open, labelled like chapter nodes', () => {
    // Arrange
    const pack = seasonGame();
    const ev = pack.events!.winter;

    // Act
    const nodes = eventNodes(ev, pack, fresh(pack), MID, statsOf(pack));

    // Assert
    expect(nodes.map((n) => [n.id, n.type, n.kind, n.title, n.state, n.limited])).toEqual([
      ['n1', 'scene', '이야기', '송년회 준비', 'open', true],
      ['n2', 'run', '토벌', '눈길 토벌', 'locked', true],
      ['n3', 'scene', '이야기', '송년회 날', 'locked', true],
      ['n4', 'scene', '결속 장면', '민호와 둘이서', 'locked', true],
    ]);
    expect(nodes[1].conditions).toEqual([{ text: '이야기: 송년회 준비 열람', met: false }]);
    expect(nodes[2].conditions.map((c) => c.met)).toEqual([false]);
  });

  it('marks a seen scene and a won run done while open, and opens what they unlock', () => {
    // Arrange
    const pack = seasonGame();
    const p = withQuests(seen(pack, fresh(pack), 'winter_story_1'), 'q_winter_hunt');

    // Act
    const nodes = eventNodes(pack.events!.winter, pack, p, MID, statsOf(pack));

    // Assert
    expect(nodes.map((n) => [n.id, n.state, n.limited])).toEqual([
      ['n1', 'done', false], ['n2', 'done', true], ['n3', 'open', true], ['n4', 'locked', true],
    ]);
  });

  it('after the event opens only seen scenes, as replays, keeps a won hunt done, and locks the rest saying the period is over', () => {
    // Arrange
    const pack = seasonGame();
    const p = withQuests(seen(pack, fresh(pack), 'winter_story_1'), 'q_winter_hunt');

    for (const now of [CLOSES, GRACE_END]) {
      // Act
      const nodes = eventNodes(pack.events!.winter, pack, p, now, statsOf(pack));

      // Assert
      expect(nodes.map((n) => [n.id, n.state, n.limited, n.playable])).toEqual([
        ['n1', 'open', false, true], ['n2', 'done', true, false], ['n3', 'locked', true, false], ['n4', 'locked', true, false],
      ]);
      expect(nodes[1].conditions.every((c) => c.met)).toBe(true);
      expect(nodes[2].conditions).toEqual([{ text: EVENT_SHUT_TEXT.over.scene, met: false }]);
    }
  });

  it('says a hunt not won before the close can no longer be started', () => {
    // Arrange
    const pack = seasonGame();
    const p = seen(pack, fresh(pack), 'winter_story_1');

    // Act
    const hunt = eventNodes(pack.events!.winter, pack, p, CLOSES + DAY, statsOf(pack))[1];

    // Assert
    expect(hunt).toMatchObject({ id: 'n2', state: 'locked', playable: false, conditions: [{ text: EVENT_SHUT_TEXT.over.run, met: false }] });
  });

  it('locks every unseen node with the line for a coming event before the event opens', () => {
    // Arrange
    const pack = seasonGame();

    // Act
    const nodes = eventNodes(pack.events!.winter, pack, fresh(pack), OPENS - 1, statsOf(pack));

    // Assert
    expect(nodes.every((n) => n.state === 'locked' && !n.playable && n.conditions.length === 1)).toBe(true);
    expect(nodes.map((n) => n.conditions[0].text)).toEqual([
      EVENT_SHUT_TEXT.soon.scene, EVENT_SHUT_TEXT.soon.run, EVENT_SHUT_TEXT.soon.scene, EVENT_SHUT_TEXT.soon.scene,
    ]);
  });

  it('lets every node not locked be played while the event is open', () => {
    const pack = seasonGame();
    const p = withQuests(seen(pack, fresh(pack), 'winter_story_1'), 'q_winter_hunt');
    const nodes = eventNodes(pack.events!.winter, pack, p, MID, statsOf(pack));
    expect(nodes.map((n) => [n.state, n.playable])).toEqual([['done', true], ['done', true], ['open', true], ['locked', false]]);
  });

  it('leaves out a node of a type this build does not know', () => {
    // Arrange
    const pack = seasonGame();
    const ev = structuredClone(pack.events!.winter);
    ev.nodes.splice(1, 0, { id: 'quiz', type: 'quiz', ref: 'x', requires: [] } as unknown as EventDef['nodes'][number]);

    // Act
    const nodes = eventNodes(ev, pack, fresh(pack), MID, statsOf(pack));

    // Assert
    expect(nodes.map((n) => n.id)).toEqual(['n1', 'n2', 'n3', 'n4']);
  });
});

describe('rewards', () => {
  const pack = seasonGame();
  const ev = pack.events!.winter;
  const s = statsOf(pack);
  /** Saw the first scene and won the run: r1 and r2 are met, r3 is not. */
  const played = withQuests(seen(pack, fresh(pack), 'winter_story_1'), 'q_winter_hunt');
  const states = (p: Progress, now: number, e: EventDef = ev) => rewardViews(e, pack, p, now, s).map((r) => r.state);

  it('is locked before the event, ready once met while open or in the grace days, expired after', () => {
    expect(states(played, OPENS - 1)).toEqual(['locked', 'locked', 'locked']);
    expect(states(played, MID)).toEqual(['ready', 'ready', 'locked']);
    expect(states(played, GRACE_END - 1)).toEqual(['ready', 'ready', 'locked']);
    expect(states(played, GRACE_END)).toEqual(['expired', 'expired', 'expired']);
  });

  it('shows each reward\'s text, currency, title and conditions', () => {
    const [r1, r2] = rewardViews(ev, pack, played, MID, s);
    expect(r1).toEqual({ id: 'r1', text: '이야기 시작하기', currency: 100, state: 'ready', conditions: [{ text: '이야기: 송년회 준비 열람', met: true }] });
    expect(r2.title).toBe('눈길 개척자');
  });

  it('claiming adds the currency, the claim and the title, and leaves the input as it was', () => {
    // Arrange
    const before = structuredClone(played);

    // Act
    const after = claimReward(played, ev, 'r2', pack, MID, s);

    // Assert
    expect(after.currency).toBe(played.currency + 200);
    expect(after.eventClaims).toEqual(['winter:r2']);
    expect(after.titles).toEqual(['눈길 개척자']);
    expect(played).toStrictEqual(before);
    expect(states(after, MID)).toEqual(['ready', 'claimed', 'locked']);
  });

  it('claiming a reward without a title adds no titles list, and a title already held is not doubled', () => {
    const first = claimReward(played, ev, 'r1', pack, MID, s);
    expect('titles' in first).toBe(false);
    const held = claimReward({ ...played, titles: ['눈길 개척자'] }, ev, 'r2', pack, MID, s);
    expect(held.titles).toEqual(['눈길 개척자']);
  });

  it('refuses a reward that is claimed, locked, expired or not there', () => {
    const claimed = claimReward(played, ev, 'r1', pack, MID, s);
    expect(() => claimReward(claimed, ev, 'r1', pack, MID, s)).toThrow(/claimed, not ready/);
    expect(() => claimReward(played, ev, 'r3', pack, MID, s)).toThrow(/locked, not ready/);
    expect(() => claimReward(played, ev, 'r1', pack, GRACE_END, s)).toThrow(/expired, not ready/);
    expect(() => claimReward(played, ev, 'nope', pack, MID, s)).toThrow(/no reward 'nope'/);
  });

  it('claims every ready reward in order, and nothing when none is ready', () => {
    // Act
    const all = claimAll(played, ev, pack, MID, s);
    const none = claimAll(all.progress, ev, pack, MID, s);

    // Assert
    expect(all.claimed).toEqual(['r1', 'r2']);
    expect(all.progress.currency).toBe(played.currency + 300);
    expect(all.progress.eventClaims).toEqual(['winter:r1', 'winter:r2']);
    expect(none).toEqual({ progress: all.progress, claimed: [] });
    expect(none.progress).toBe(all.progress);
  });

  /** A rerun of the fixture's event, `id`, open from `opens` for two weeks. */
  const rerunOf = (id: string, opens: string, of = 'winter'): EventDef => ({
    ...structuredClone(ev), id, rerunOf: of, opens, closes: new Date(eventTime(opens) + 14 * DAY).toISOString(),
  });

  it('counts a reward claimed in the original event as claimed in its rerun, and saves the rerun\'s claims under the original\'s id', () => {
    // Arrange
    const rerun = rerunOf('winter2', '2028-01-01T05:00:00+09:00');
    const claimedFirst = claimReward(played, ev, 'r1', pack, MID, s);
    const inRerun = eventTime(rerun.opens) + DAY;

    // Act
    const result = claimAll(claimedFirst, rerun, pack, inRerun, s);

    // Assert
    expect(rewardClaimed(claimedFirst, rerun, 'r1')).toBe(true);
    expect(result.claimed).toEqual(['r2']);
    expect(result.progress.eventClaims).toEqual(['winter:r1', claimKey('winter', 'r2')]);
    expect(rewardViews(rerun, pack, result.progress, inRerun, s).map((r) => r.state)).toEqual(['claimed', 'claimed', 'locked']);
  });

  it('pays a reward once over two reruns of one original: a claim in the first rerun is claimed in the second', () => {
    // Arrange
    const first = rerunOf('winter_r1', '2028-01-01T05:00:00+09:00');
    const second = rerunOf('winter_r2', '2029-01-01T05:00:00+09:00');
    const inFirst = eventTime(first.opens) + DAY, inSecond = eventTime(second.opens) + DAY;
    const claimedInFirst = claimReward(played, first, 'r1', pack, inFirst, s);

    // Act
    const views = rewardViews(second, pack, claimedInFirst, inSecond, s).map((r) => r.state);
    const result = claimAll(claimedInFirst, second, pack, inSecond, s);

    // Assert
    expect(views).toEqual(['claimed', 'ready', 'locked']);
    expect(() => claimReward(claimedInFirst, second, 'r1', pack, inSecond, s)).toThrow(/claimed, not ready/);
    expect(result.claimed).toEqual(['r2']);
    expect(result.progress.currency).toBe(played.currency + 300);
  });

  it('counts a claim made in a rerun as claimed in the original while the original is still in its grace days', () => {
    // Arrange: the rerun opens a day after the original closes, inside its grace days.
    const rerun = rerunOf('winter2', '2027-01-16T05:00:00+09:00');
    const now = eventTime(rerun.opens) + HOUR;
    const claimedInRerun = claimReward(played, rerun, 'r1', pack, now, s);

    // Act
    const original = states(claimedInRerun, now);

    // Assert
    expect([eventPhase(ev, now), eventPhase(rerun, now)]).toEqual(['grace', 'open']);
    expect(original).toEqual(['claimed', 'ready', 'locked']);
    expect(() => claimReward(claimedInRerun, ev, 'r1', pack, now, s)).toThrow(/claimed, not ready/);
    expect(claimAll(claimedInRerun, ev, pack, now, s).progress.currency).toBe(played.currency + 300);
  });

  it('still counts a claim saved under the rerun\'s own id', () => {
    const rerun = rerunOf('winter2', '2028-01-01T05:00:00+09:00');
    expect(rewardClaimed({ ...played, eventClaims: ['winter2:r1'] }, rerun, 'r1')).toBe(true);
  });
});

describe('timeLeftText', () => {
  const ev = plainEvent('e', OPENS_ISO, CLOSES_ISO);
  const at = (now: number) => timeLeftText(ev, now);

  it('counts whole days down while a day or more is left, so a day and some hours says D-1', () => {
    expect(at(CLOSES - 12 * DAY)).toBe('D-12');
    expect(at(CLOSES - 13 * DAY + 1)).toBe('D-12');
    expect(at(CLOSES - 2 * DAY)).toBe('D-2');
    expect(at(CLOSES - 47 * HOUR)).toBe('D-1');
    expect(at(CLOSES - 25 * HOUR)).toBe('D-1');
    expect(at(CLOSES - DAY)).toBe('D-1');
  });

  it('counts whole hours under a day, and says it ends soon under an hour', () => {
    expect(at(CLOSES - DAY + 1)).toBe('23시간 남음');
    expect(at(CLOSES - 13.5 * HOUR)).toBe('13시간 남음');
    expect(at(CLOSES - HOUR)).toBe('1시간 남음');
    expect(at(CLOSES - HOUR + 1)).toBe('곧 종료');
    expect(at(CLOSES - 1)).toBe('곧 종료');
  });

  it('counts whole days down to the start, and says it starts soon under a day', () => {
    expect(at(OPENS - 2 * DAY)).toBe('시작 D-2');
    expect(at(OPENS - 47 * HOUR)).toBe('시작 D-1');
    expect(at(OPENS - 25 * HOUR)).toBe('시작 D-1');
    expect(at(OPENS - DAY)).toBe('시작 D-1');
    expect(at(OPENS - DAY + 1)).toBe('곧 시작');
  });

  it('counts the claim days left to the deadline without saying 보상 again, then says it is over', () => {
    expect(at(CLOSES)).toBe('마감 D-7');
    expect(at(CLOSES + 4 * DAY)).toBe('마감 D-3');
    expect(at(GRACE_END - 47 * HOUR)).toBe('마감 D-1');
    expect(at(GRACE_END - 25 * HOUR)).toBe('마감 D-1');
    expect(at(GRACE_END - DAY + 1)).toBe('마감 23시간 전');
    expect(at(GRACE_END - HOUR)).toBe('마감 1시간 전');
    expect(at(GRACE_END - 1)).toBe('곧 마감');
    expect(at(GRACE_END)).toBe('종료');
  });
});

describe('galleryHidden', () => {
  it('hides nothing while the event is open', () => {
    const pack = seasonGame();
    expect(galleryHidden(pack, fresh(pack), MID).size).toBe(0);
  });

  it('hides the unseen scenes of an event that is not open, and keeps the seen ones', () => {
    // Arrange
    const pack = seasonGame();
    const p = seen(pack, fresh(pack), 'winter_story_1');

    // Act
    const after = galleryHidden(pack, p, GRACE_END);
    const before = galleryHidden(pack, p, OPENS - 1);

    // Assert
    expect([...after].sort()).toEqual(['minho_adult_1', 'winter_story_2']);
    expect([...before].sort()).toEqual(['minho_adult_1', 'winter_story_2']);
  });

  it('keeps a closed event\'s scene that an open rerun lists', () => {
    const pack = seasonGame();
    const rerun: EventDef = { ...structuredClone(pack.events!.winter), id: 'winter2', rerunOf: 'winter', opens: '2028-01-01T05:00:00+09:00', closes: '2028-01-15T05:00:00+09:00' };
    pack.events!.winter2 = rerun;
    expect(galleryHidden(pack, fresh(pack), eventTime(rerun.opens)).size).toBe(0);
  });

  it('hides a season scene reached only through a chain from an event\'s scene or hunt, before the event and after it', () => {
    // Arrange: a story chains on to one stand-in scene, the hunt to another; no node lists either.
    const pack = withChains();

    for (const now of [OPENS - DAY, GRACE_END + DAY]) {
      // Act
      const hidden = galleryHidden(pack, fresh(pack), now);

      // Assert
      expect(hidden.has('minho_adult_2')).toBe(true);
      expect(hidden.has('minho_adult_3')).toBe(true);
    }
    expect(galleryHidden(pack, fresh(pack), MID).size).toBe(0);
  });

  it('keeps a chapter\'s scene that an event also lists, before and after that event', () => {
    // Arrange: the event features the chapter's first adult scene.
    const pack = seasonGame();
    pack.events!.winter.nodes.push({ id: 'n5', type: 'scene', ref: 'kai_adult_1', requires: [] });

    // Act + Assert
    for (const now of [OPENS - DAY, GRACE_END + DAY]) expect(galleryHidden(pack, fresh(pack), now).has('kai_adult_1')).toBe(false);
  });
});

/** The season game with chains: winter_story_2 leads on to minho_adult_2, the hunt to minho_adult_3 (stand-ins, no conditions). */
function withChains(): ContentPack {
  const pack = seasonGame();
  for (const id of ['minho_adult_2', 'minho_adult_3']) {
    pack.scenes[id] = { id, kind: 'adult', char: 'minho', stage: 6, requires: [], script: 'minho_adult_1', onComplete: {} };
  }
  pack.scenes.winter_story_2.next = { scene: 'minho_adult_2' };
  pack.runs.winter_hunt.next = { scene: 'minho_adult_3' };
  return pack;
}

describe('seasonContent and seasonShut', () => {
  it('counts what an event\'s nodes lead to through scene and hunt chains, each with its events', () => {
    // Arrange
    const pack = withChains();

    // Act
    const season = seasonContent(pack);

    // Assert
    expect([...season.scenes.keys()].sort()).toEqual(['minho_adult_1', 'minho_adult_2', 'minho_adult_3', 'winter_story_1', 'winter_story_2']);
    expect([...season.runs.keys()]).toEqual(['winter_hunt']);
    expect(season.scenes.get('minho_adult_3')).toEqual(['winter']);
  });

  it('leaves out what a chapter leads to, chains included, though an event lists it', () => {
    // Arrange: the event lists the chapter's story, whose chain reaches the chapter's adult scene.
    const pack = seasonGame();
    pack.scenes.ch1_intro.next = { scene: 'kai_adult_2' };
    pack.events!.winter.nodes.push({ id: 'n5', type: 'scene', ref: 'ch1_intro', requires: [] }, { id: 'n6', type: 'run', ref: 'ch1_hunt1', requires: [] });

    // Act
    const season = seasonContent(pack);

    // Assert
    for (const id of ['ch1_intro', 'kai_adult_1', 'kai_adult_2']) expect(season.scenes.has(id)).toBe(false);
    expect(season.runs.has('ch1_hunt1')).toBe(false);
  });

  it('follows a story that leads on to a hunt, and ends a loop of links', () => {
    // Arrange: winter_story_1 → the hunt → winter_story_1 again.
    const pack = seasonGame();
    pack.events!.winter.nodes = [{ id: 'n1', type: 'scene', ref: 'winter_story_1', requires: [] }];
    pack.scenes.winter_story_1.next = { run: 'winter_hunt' };
    pack.runs.winter_hunt.next = { scene: 'winter_story_1' };

    // Act
    const season = seasonContent(pack);

    // Assert
    expect([...season.scenes.keys()]).toEqual(['winter_story_1']);
    expect([...season.runs.keys()]).toEqual(['winter_hunt']);
  });

  it('follows a hunt\'s intro story, and leaves a chapter hunt\'s intro regular', () => {
    // Arrange: the season hunt plays a story of its own before it (RunDef.intro); the chapter hunt
    // plays the chapter's 발령 (the pack's only other story) that no chapter node names by itself.
    const pack = seasonGame();
    pack.scenes.winter_intro = { id: 'winter_intro', kind: 'story', requires: [], script: 'ch1_intro', onComplete: {} };
    pack.runs.winter_hunt.intro = { scene: 'winter_intro' };
    pack.scenes.hunt_intro = { id: 'hunt_intro', kind: 'story', requires: [], script: 'ch1_intro', onComplete: {} };
    pack.runs.ch1_hunt1.intro = { scene: 'hunt_intro' };
    pack.events!.winter.nodes.push({ id: 'n5', type: 'run', ref: 'ch1_hunt1', requires: [] });

    // Act
    const season = seasonContent(pack);

    // Assert
    expect(season.scenes.get('winter_intro')).toEqual(['winter']);
    expect(season.scenes.has('hunt_intro')).toBe(false);
  });

  it('shuts the season\'s scenes and hunt outside the open days, and opens them with a rerun', () => {
    // Arrange
    const pack = withChains();
    const rerun: EventDef = { ...structuredClone(pack.events!.winter), id: 'winter2', rerunOf: 'winter', opens: '2028-01-01T05:00:00+09:00', closes: '2028-01-15T05:00:00+09:00' };

    // Act
    const before = seasonShut(pack, OPENS - 1), open = seasonShut(pack, MID), grace = seasonShut(pack, CLOSES);
    pack.events!.winter2 = rerun;
    const again = seasonShut(pack, eventTime(rerun.opens));

    // Assert
    expect(before.runs.has('winter_hunt') && before.scenes.has('minho_adult_3')).toBe(true);
    expect(open.scenes.size + open.runs.size).toBe(0);
    expect(grace.runs.has('winter_hunt') && grace.scenes.has('winter_story_1')).toBe(true);
    expect(again.scenes.size + again.runs.size).toBe(0);
  });

  it('shuts nothing in a pack without events', () => {
    const shut = seasonShut(loadTestPack(), MID);
    expect(shut.scenes.size + shut.runs.size).toBe(0);
  });
});

describe('nodeDone', () => {
  it('is a seen scene, or a hunt whose quest is done', () => {
    const pack = seasonGame();
    const p = withQuests(seen(pack, fresh(pack), 'winter_story_1'), 'q_winter_hunt');
    expect(nodeDone({ type: 'scene', ref: 'winter_story_1' }, pack, p)).toBe(true);
    expect(nodeDone({ type: 'scene', ref: 'winter_story_2' }, pack, p)).toBe(false);
    expect(nodeDone({ type: 'run', ref: 'winter_hunt' }, pack, p)).toBe(true);
    expect(nodeDone({ type: 'run', ref: 'winter_hunt' }, pack, fresh(pack))).toBe(false);
  });
});

describe('eventProblems', () => {
  /** The problems of the fixture's event after `edit`, keyed as `winter`. */
  function problems(edit: (ev: Record<string, unknown>) => void): string[] {
    const pack = seasonGame();
    const ev = structuredClone(pack.events!.winter) as unknown as Record<string, unknown>;
    edit(ev);
    return eventProblems(ev, pack, 'winter');
  }

  it('finds nothing wrong with the fixture\'s event, or with fields and node types it does not know', () => {
    expect(problems(() => {})).toEqual([]);
    expect(problems((ev) => {
      ev.sticker = 'new field';
      (ev.nodes as unknown[]).push({ id: 'n9', type: 'quiz', quiz: 'x' });
    })).toEqual([]);
  });

  it('reports a value that is not an event', () => {
    expect(eventProblems('winter', seasonGame(), 'winter')).toEqual(['events.winter: not an event']);
  });

  it('reports an id that is not its key, or not text', () => {
    expect(problems((ev) => { ev.id = 'spring'; })).toEqual(["events.winter.id: not 'winter'"]);
    expect(problems((ev) => { ev.id = 3; })).toEqual(['events.winter.id: not text']);
  });

  it('reports a missing title', () => {
    expect(problems((ev) => { delete ev.title; })).toEqual(['events.winter.title: not a text']);
  });

  it('reports times without an offset, and a close that is not after the open', () => {
    expect(problems((ev) => { ev.opens = '2027-01-01T05:00:00'; })).toEqual(['events.winter.opens: not an ISO 8601 time with an offset']);
    expect(problems((ev) => { ev.closes = ev.opens; })).toEqual(['events.winter.closes: not after opens']);
  });

  it('reports a node id used twice', () => {
    expect(problems((ev) => { (ev.nodes as { id: string }[])[1].id = 'n1'; })).toEqual(['events.winter.nodes.n1.id: used twice']);
  });

  it('reports a node pointing at a scene or a run the pack does not have', () => {
    expect(problems((ev) => { (ev.nodes as { ref: string }[])[0].ref = 'ghost_scene'; })).toEqual(["events.winter.nodes.n1.ref: unknown scene 'ghost_scene'"]);
    expect(problems((ev) => { (ev.nodes as { ref: string }[])[1].ref = 'ghost_run'; })).toEqual(["events.winter.nodes.n2.ref: unknown run 'ghost_run'"]);
  });

  it('reports art that is not a picture name', () => {
    expect(problems((ev) => { ev.art = 'Event Winter.png'; })).toEqual(['events.winter.art: not a picture name']);
  });

  it('reports art that only a story shows, a CG or a background, which boot does not load for the lobby or the hub', () => {
    const story = 'events.winter.art: a story picture (cg_ or a background), which only a story loads; name another picture';
    expect(problems((ev) => { ev.art = 'cg_winter_party'; })).toEqual([story]);
    expect(problems((ev) => { ev.art = 'bg_office_day'; })).toEqual([story]);
    expect(problems((ev) => { ev.art = 'event_winter'; })).toEqual([]);
  });

  it('reports a hunt node whose run completes no quest, which the hub could never mark done', () => {
    // Arrange
    const pack = seasonGame();
    delete pack.runs.winter_hunt.completesQuest;

    // Act
    const found = eventProblems(pack.events!.winter, pack, 'winter');

    // Assert: the node, and the reward that waits on the quest it no longer completes.
    expect(found).toEqual(["events.winter.nodes.n2.ref: run 'winter_hunt' completes no quest", "events.winter.rewards.r2.requires: unknown quest 'q_winter_hunt'"]);
  });

  it('reports a character the pack does not have', () => {
    expect(problems((ev) => { ev.chars = ['minho', 'ghost']; })).toEqual(["events.winter.chars: unknown character 'ghost'"]);
  });

  it('reports reward currency that is not a whole number 0 or more', () => {
    for (const currency of [-1, 2.5, '100']) {
      expect(problems((ev) => { (ev.rewards as { currency: unknown }[])[0].currency = currency; })).toEqual(['events.winter.rewards.r1.currency: not a whole number 0 or more']);
    }
  });

  it('reports reward titles that are empty or over 12 characters', () => {
    expect(problems((ev) => { (ev.rewards as { title: string }[])[1].title = '가나다라마바사아자차카타파'; })).toEqual(['events.winter.rewards.r2.title: not 1 to 12 characters']);
    expect(problems((ev) => { (ev.rewards as { title: string }[])[1].title = ' '; })).toEqual(['events.winter.rewards.r2.title: not 1 to 12 characters']);
    expect(problems((ev) => { (ev.rewards as { title: string }[])[1].title = '가나다라마바사아자차카타'; })).toEqual([]);
  });

  it('reports a reward id used twice', () => {
    expect(problems((ev) => { (ev.rewards as { id: string }[])[1].id = 'r1'; })).toEqual(['events.winter.rewards.r1.id: used twice']);
  });

  it('reports conditions as validatePack does, and a requires that is not a list', () => {
    expect(problems((ev) => { (ev.nodes as { requires: unknown[] }[])[0].requires = [{ kind: 'flag', id: 'no_such_flag' }]; }))
      .toEqual(["events.winter.nodes.n1.requires: unknown flag 'no_such_flag'"]);
    expect(problems((ev) => { (ev.rewards as { requires: unknown }[])[0].requires = [{ kind: 'moon' }]; }))
      .toEqual(["events.winter.rewards.r1.requires: unknown condition 'moon'"]);
    expect(problems((ev) => { delete (ev.rewards as { requires?: unknown }[])[0].requires; }))
      .toEqual(['events.winter.rewards.r1.requires: not a list of conditions']);
  });

  it('reports a rerunOf that is not an event id', () => {
    expect(problems((ev) => { ev.rerunOf = 7; })).toEqual(['events.winter.rerunOf: not an event id']);
  });

  it('reports a rerunOf that names another rerun, and takes one naming the original or an event the pack no longer has', () => {
    // Arrange
    const pack = seasonGame();
    pack.events!.winter_r1 = { ...structuredClone(pack.events!.winter), id: 'winter_r1', rerunOf: 'winter' };
    const second = (of: string): EventDef => ({ ...structuredClone(pack.events!.winter), id: 'winter_r2', rerunOf: of });

    // Act
    const chained = eventProblems(second('winter_r1'), pack, 'winter_r2');
    const toOriginal = eventProblems(second('winter'), pack, 'winter_r2');
    const toGone = eventProblems(second('autumn'), pack, 'winter_r2');

    // Assert
    expect(chained).toEqual(["events.winter_r2.rerunOf: 'winter_r1' is a rerun of 'winter'; name the original"]);
    expect(toOriginal).toEqual([]);
    expect(toGone).toEqual([]);
  });

  it('takes a rerunOf naming an event whose own rerunOf names itself, which saves claims under that same id', () => {
    const pack = seasonGame();
    pack.events!.winter.rerunOf = 'winter';
    const rerun: EventDef = { ...structuredClone(pack.events!.winter), id: 'winter2', rerunOf: 'winter' };
    expect(eventProblems(rerun, pack, 'winter2')).toEqual([]);
  });
});

describe('dropBadEvents', () => {
  it('drops only the events with problems, names them, and leaves the input as it was', () => {
    // Arrange
    const pack = seasonGame();
    pack.events!.broken = { ...structuredClone(pack.events!.winter), id: 'broken', closes: '2026-01-01T05:00:00+09:00' };
    const before = structuredClone(pack);

    // Act
    const { pack: out, warnings } = dropBadEvents(pack);

    // Assert
    expect(Object.keys(out.events!)).toEqual(['winter']);
    expect(warnings).toEqual(['events.broken.closes: not after opens']);
    expect(out.characters).toBe(pack.characters);
    expect(pack).toStrictEqual(before);
  });

  it('gives back the very pack when every event is good, or when it has none', () => {
    const season = seasonGame();
    expect(dropBadEvents(season)).toEqual({ pack: season, warnings: [] });
    expect(dropBadEvents(season).pack).toBe(season);
    const plain = loadTestPack();
    expect(dropBadEvents(plain).pack).toBe(plain);
  });

  it('empties events that are not a set of events by id', () => {
    const pack = seasonGame();
    (pack as { events: unknown }).events = ['winter'];
    const out = dropBadEvents(pack);
    expect(out.pack.events).toEqual({});
    expect(out.warnings).toHaveLength(1);
  });
});
