// Vitest: season events (src/core/events.ts, spec 2026-12-23-seasons-ranking-board §2.1-§2.2):
// phases and their boundaries, the hub's lists, nodes and rewards, claiming (with reruns), the
// time-left line, the gallery's hidden scenes, and the checks that drop only a bad event.
// Deterministic: every moment is computed from the fixture's own times.
import { describe, expect, it } from 'vitest';
import {
  EVENT_GRACE_DAYS, EVENT_LIMITED_TEXT, bannerEvent, claimAll, claimKey, claimReward, dropBadEvents,
  eventList, eventNodes, eventPhase, eventProblems, eventTime, galleryHidden, rewardClaimed, rewardViews,
  timeLeftText,
} from '../../../src/core/events';
import { mergePacks } from '../../../src/core/packMerge';
import { completeScene, newProgress, type Progress } from '../../../src/core/progress';
import { defaultTuning } from '../../../src/core/tuning';
import type { ContentPack, EventDef, StatBlock } from '../../../src/core/types';
import { importGraph, usesGlob } from '../content/importGraph';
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
      ['n4', 'scene', '회상', '민호와 둘이서', 'locked', true],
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

  it('after the event opens only seen scenes, as replays, and locks the rest with one period line', () => {
    // Arrange
    const pack = seasonGame();
    const p = withQuests(seen(pack, fresh(pack), 'winter_story_1'), 'q_winter_hunt');

    for (const now of [CLOSES, GRACE_END]) {
      // Act
      const nodes = eventNodes(pack.events!.winter, pack, p, now, statsOf(pack));

      // Assert
      expect(nodes.map((n) => [n.id, n.state, n.limited])).toEqual([
        ['n1', 'open', false], ['n2', 'locked', true], ['n3', 'locked', true], ['n4', 'locked', true],
      ]);
      expect(nodes[1].conditions).toEqual([{ text: EVENT_LIMITED_TEXT, met: false }]);
    }
  });

  it('locks every unseen node with the period line before the event opens', () => {
    const pack = seasonGame();
    const nodes = eventNodes(pack.events!.winter, pack, fresh(pack), OPENS - 1, statsOf(pack));
    expect(nodes.every((n) => n.state === 'locked' && n.conditions.length === 1 && n.conditions[0].text === EVENT_LIMITED_TEXT)).toBe(true);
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

  it('counts the grace days left as the open days are counted, then says it is over', () => {
    expect(at(CLOSES)).toBe('보상 받기 D-7');
    expect(at(CLOSES + 4 * DAY)).toBe('보상 받기 D-3');
    expect(at(GRACE_END - 47 * HOUR)).toBe('보상 받기 D-1');
    expect(at(GRACE_END - 25 * HOUR)).toBe('보상 받기 D-1');
    expect(at(GRACE_END - DAY + 1)).toBe('보상 받기 23시간 남음');
    expect(at(GRACE_END - 1)).toBe('보상 받기 곧 종료');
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
});

describe('eventProblems', () => {
  const tuning = defaultTuning;
  /** The problems of the fixture's event after `edit`, keyed as `winter`. */
  function problems(edit: (ev: Record<string, unknown>) => void): string[] {
    const pack = seasonGame();
    const ev = structuredClone(pack.events!.winter) as unknown as Record<string, unknown>;
    edit(ev);
    return eventProblems(ev, pack, tuning, 'winter');
  }
  const winter = () => seasonGame().events!.winter;

  it('finds nothing wrong with the fixture\'s event, or with fields and node types it does not know', () => {
    expect(problems(() => {})).toEqual([]);
    expect(problems((ev) => {
      ev.sticker = 'new field';
      (ev.nodes as unknown[]).push({ id: 'n9', type: 'quiz', quiz: 'x' });
    })).toEqual([]);
  });

  it('reports a value that is not an event', () => {
    expect(eventProblems('winter', seasonGame(), tuning, 'winter')).toEqual(['events.winter: not an event']);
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

  it('reports a character the pack does not have', () => {
    expect(problems((ev) => { ev.chars = ['minho', 'ghost']; })).toEqual(["events.winter.chars: unknown character 'ghost'"]);
  });

  it('reports reward currency that is not a whole number 0 or more', () => {
    for (const currency of [-1, 2.5, '100']) {
      expect(problems((ev) => { (ev.rewards as { currency: unknown }[])[0].currency = currency; })).toEqual(['events.winter.rewards.r1.currency: not a whole number 0 or more']);
    }
  });

  it('reports reward and ranking titles that are empty or over 12 characters', () => {
    expect(problems((ev) => { (ev.rewards as { title: string }[])[1].title = '가나다라마바사아자차카타파'; })).toEqual(['events.winter.rewards.r2.title: not 1 to 12 characters']);
    expect(problems((ev) => { (ev.rewards as { title: string }[])[1].title = ' '; })).toEqual(['events.winter.rewards.r2.title: not 1 to 12 characters']);
    expect(problems((ev) => { (ev.ranking as { title: string }).title = '가나다라마바사아자차카타파'; })).toEqual(['events.winter.ranking.title: not 1 to 12 characters']);
    expect(problems((ev) => { (ev.rewards as { title: string }[])[1].title = '가나다라마바사아자차카타'; })).toEqual([]);
  });

  it('reports a reward id used twice', () => {
    expect(problems((ev) => { (ev.rewards as { id: string }[])[1].id = 'r1'; })).toEqual(['events.winter.rewards.r1.id: used twice']);
  });

  it('reports a ranking run the pack does not have, or one without a par', () => {
    expect(problems((ev) => { (ev.ranking as { run: string }).run = 'ghost_run'; })).toEqual(["events.winter.ranking.run: unknown run 'ghost_run'"]);
    const pack = seasonGame();
    delete pack.runs.winter_hunt.par;
    expect(eventProblems(winter(), pack, tuning, 'winter')).toEqual(["events.winter.ranking.run: run 'winter_hunt' has no par"]);
  });

  it('reports ranking attempts that are not a whole number 1 to 10', () => {
    for (const attempts of [0, 11, 2.5]) {
      expect(problems((ev) => { (ev.ranking as { attempts: unknown }).attempts = attempts; })).toEqual(['events.winter.ranking.attempts: not a whole number 1 to 10']);
    }
    expect(problems((ev) => { (ev.ranking as { attempts: unknown }).attempts = 10; })).toEqual([]);
  });

  it('reports a ranking level that is not a whole number 1 to the level cap', () => {
    const max = tuning.levelMax;
    for (const level of [0, max + 1, 1.5]) {
      expect(problems((ev) => { (ev.ranking as { level: unknown }).level = level; })).toEqual([`events.winter.ranking.level: not a whole number 1 to ${max}`]);
    }
    expect(problems((ev) => { (ev.ranking as { level: unknown }).level = max; })).toEqual([]);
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
    const chained = eventProblems(second('winter_r1'), pack, tuning, 'winter_r2');
    const toOriginal = eventProblems(second('winter'), pack, tuning, 'winter_r2');
    const toGone = eventProblems(second('autumn'), pack, tuning, 'winter_r2');

    // Assert
    expect(chained).toEqual(["events.winter_r2.rerunOf: 'winter_r1' is a rerun of 'winter'; name the original"]);
    expect(toOriginal).toEqual([]);
    expect(toGone).toEqual([]);
  });

  it('takes a rerunOf naming an event whose own rerunOf names itself, which saves claims under that same id', () => {
    const pack = seasonGame();
    pack.events!.winter.rerunOf = 'winter';
    const rerun: EventDef = { ...structuredClone(pack.events!.winter), id: 'winter2', rerunOf: 'winter' };
    expect(eventProblems(rerun, pack, tuning, 'winter2')).toEqual([]);
  });
});

describe('dropBadEvents', () => {
  it('drops only the events with problems, names them, and leaves the input as it was', () => {
    // Arrange
    const pack = seasonGame();
    pack.events!.broken = { ...structuredClone(pack.events!.winter), id: 'broken', closes: '2026-01-01T05:00:00+09:00' };
    const before = structuredClone(pack);

    // Act
    const { pack: out, warnings } = dropBadEvents(pack, defaultTuning);

    // Assert
    expect(Object.keys(out.events!)).toEqual(['winter']);
    expect(warnings).toEqual(['events.broken.closes: not after opens']);
    expect(out.characters).toBe(pack.characters);
    expect(pack).toStrictEqual(before);
  });

  it('gives back the very pack when every event is good, or when it has none', () => {
    const season = seasonGame();
    expect(dropBadEvents(season, defaultTuning)).toEqual({ pack: season, warnings: [] });
    expect(dropBadEvents(season, defaultTuning).pack).toBe(season);
    const plain = loadTestPack();
    expect(dropBadEvents(plain, defaultTuning).pack).toBe(plain);
  });

  it('empties events that are not a set of events by id', () => {
    const pack = seasonGame();
    (pack as { events: unknown }).events = ['winter'];
    const out = dropBadEvents(pack, defaultTuning);
    expect(out.pack.events).toEqual({});
    expect(out.warnings).toHaveLength(1);
  });
});

describe('events.ts stays bundleable', () => {
  it('reaches no module that reads the md scripts', () => {
    const files = importGraph(new URL('../../../src/core/events.ts', import.meta.url));
    for (const [url, text] of files) {
      expect(url, url).not.toMatch(/\/(content|baseScripts)\.ts$/);
      expect(usesGlob(text), url).toBe(false);
    }
  });
});
