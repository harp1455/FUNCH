// Vitest: what the event hub writes on its rows and buttons (src/core/eventHub.ts): the event it
// shows, each node's button and second line, each reward's button and what it gives, the call to
// action, the tabs' counts, the claim toasts and the event list. Deterministic: every moment comes
// from the season fixture's own times (winter: 2027-01-01 05:00 to 2027-01-15 05:00, +09:00).
import { describe, expect, it } from 'vitest';
import { EVENT_GRACE_DAYS, EVENT_LIMITED_TEXT, claimReward, eventNodes, eventTime, rewardViews } from '../../../src/core/events';
import {
  HUB_TABS, PHASE_NAMES, REWARD_BUTTONS, claimToasts, hubCall, hubEvent, hubEventList, hubSignature, nextEventNode, nodeButton,
  nodeLine, rewardGives, rewardLine, tabCounts,
} from '../../../src/core/eventHub';
import { mergePacks } from '../../../src/core/packMerge';
import { completeScene, newProgress, withJoined, type Progress } from '../../../src/core/progress';
import type { ContentPack, EventDef, StatBlock } from '../../../src/core/types';
import { loadTestPack } from '../fixtures/pack';
import { loadSeasonPack } from '../fixtures/season';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const OPENS = eventTime('2027-01-01T05:00:00+09:00');
const CLOSES = eventTime('2027-01-15T05:00:00+09:00');
const BEFORE = OPENS - 2 * DAY;
const MID = OPENS + 3 * DAY;
const IN_GRACE = CLOSES + DAY;
const AFTER = CLOSES + (EVENT_GRACE_DAYS + 1) * DAY;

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
function copyOf(pack: ContentPack, id: string, opens: string, closes: string): EventDef {
  return { ...structuredClone(pack.events!.winter), id, opens, closes };
}

/** The winter event's node views and reward views for `p` at `now`. */
function views(pack: ContentPack, p: Progress, now: number) {
  const ev = pack.events!.winter;
  return { nodes: eventNodes(ev, pack, p, now, statsOf(pack)), rewards: rewardViews(ev, pack, p, now, statsOf(pack)) };
}

describe('hubEvent', () => {
  it('shows the chosen event whatever its phase, and the banner event when none is chosen', () => {
    // Arrange
    const pack = seasonGame();

    // Act + Assert
    expect(hubEvent(pack, AFTER, 'winter')?.id).toBe('winter');
    expect(hubEvent(pack, MID)?.id).toBe('winter');
    expect(hubEvent(pack, IN_GRACE)?.id).toBe('winter');
  });

  it('is empty after the reward days, before the event and for an id the pack does not have', () => {
    const pack = seasonGame();
    expect(hubEvent(pack, AFTER)).toBeNull();
    expect(hubEvent(pack, BEFORE)).toBeNull();
    expect(hubEvent(pack, AFTER, 'spring')).toBeNull();
    expect(hubEvent(loadTestPack(), MID)).toBeNull();
  });
});

describe('node rows', () => {
  it('offers the first scene to watch and shows what the locked ones wait on', () => {
    // Arrange
    const pack = seasonGame();

    // Act
    const { nodes } = views(pack, newProgress(pack), MID);

    // Assert
    expect(nodes.map(nodeButton)).toEqual([{ label: '보기' }, null, null, null]);
    expect(nodeLine(nodes[0])).toEqual({ text: '이야기 장면', tone: 'open' });
    expect(nodeLine(nodes[1]).tone).toBe('locked');
    expect(nodeLine(nodes[1]).text).toContain('송년회 준비');
  });

  it('says 다시 보기 and 완료 for a seen scene, and 출격 for the run it opens', () => {
    const pack = seasonGame();
    const { nodes } = views(pack, seen(pack, newProgress(pack), 'winter_story_1'), MID);
    expect(nodeButton(nodes[0])).toEqual({ label: '다시 보기' });
    expect(nodeLine(nodes[0])).toEqual({ text: '완료', tone: 'done' });
    expect(nodeButton(nodes[1])).toEqual({ label: '출격' });
    expect(nodeLine(nodes[1])).toEqual({ text: '토벌', tone: 'open' });
    expect(nodeLine(nodes[1], pack.runs.winter_hunt)).toEqual({ text: '토벌 2판 · 판 사이 증강', tone: 'open' });
  });

  it('says 다시 토벌 for a run whose quest is done', () => {
    const pack = seasonGame();
    const p = { ...seen(pack, newProgress(pack), 'winter_story_1'), questsDone: ['q_winter_hunt'] };
    const { nodes } = views(pack, p, MID);
    expect(nodeButton(nodes[1])).toEqual({ label: '다시 토벌' });
    expect(nodeLine(nodes[1]).tone).toBe('done');
  });

  it('after the event replays only the seen scene; the rest say they were for the period only', () => {
    const pack = seasonGame();
    const { nodes } = views(pack, seen(pack, newProgress(pack), 'winter_story_1'), AFTER);
    expect(nodes.map(nodeButton)).toEqual([{ label: '다시 보기' }, null, null, null]);
    expect(nodes.slice(1).map(n => nodeLine(n).text)).toEqual([EVENT_LIMITED_TEXT, EVENT_LIMITED_TEXT, EVENT_LIMITED_TEXT]);
  });
});

describe('nextEventNode and hubCall', () => {
  it('plays the first unseen scene of an open event', () => {
    // Arrange
    const pack = seasonGame();
    const { nodes, rewards } = views(pack, newProgress(pack), MID);

    // Act
    const call = hubCall('open', nodes, rewards);

    // Assert
    expect(nextEventNode(nodes)?.id).toBe('n1');
    expect(call).toMatchObject({ kind: 'play', label: '다음 — 송년회 준비' });
  });

  it('goes on to the run once the first scene is seen', () => {
    const pack = seasonGame();
    const p = claimReward(seen(pack, newProgress(pack), 'winter_story_1'), pack.events!.winter, 'r1', pack, MID, statsOf(pack));
    const { nodes, rewards } = views(pack, p, MID);
    expect(hubCall('open', nodes, rewards)).toMatchObject({ kind: 'play', label: '다음 — 눈길 토벌' });
  });

  it('opens the rewards when nothing is left to play but rewards wait, in the event or its reward days', () => {
    const pack = seasonGame();
    const p = seen(pack, newProgress(pack), 'winter_story_1');
    const grace = views(pack, p, IN_GRACE);
    expect(hubCall('grace', grace.nodes, grace.rewards)).toEqual({ kind: 'rewards', label: '보상 받기' });
  });

  it('is off with a reason before, when all is done, and after', () => {
    const pack = seasonGame();
    const fresh = newProgress(pack);
    const before = views(pack, fresh, BEFORE), after = views(pack, fresh, AFTER);
    expect(hubCall('soon', before.nodes, before.rewards)).toEqual({ kind: 'none', label: '곧 시작해요' });
    expect(hubCall('closed', after.nodes, after.rewards)).toEqual({ kind: 'none', label: '기간이 끝났어요' });
    expect(hubCall('open', [], [])).toEqual({ kind: 'none', label: '모두 마쳤어요' });
  });
});

describe('reward rows', () => {
  it('labels each state, and only 받기 takes a tap', () => {
    expect(REWARD_BUTTONS).toEqual({
      ready: { label: '받기', enabled: true }, claimed: { label: '받음', enabled: false },
      locked: { label: '잠김', enabled: false }, expired: { label: '기간 종료', enabled: false },
    });
  });

  it('says what a reward gives: currency, a title, or both', () => {
    expect(rewardGives({ currency: 100 })).toBe('+100');
    expect(rewardGives({ title: '송년회 손님' })).toBe('칭호 「송년회 손님」');
    expect(rewardGives({ currency: 200, title: '눈길 개척자' })).toBe('+200 · 칭호 「눈길 개척자」');
    expect(rewardGives({ currency: 0 })).toBe('');
  });

  it('shows a ready reward\'s gift, a locked one\'s first missing condition, then 받았어요 and 기간이 끝났어요', () => {
    // Arrange
    const pack = seasonGame(), ev = pack.events!.winter;
    const p = seen(pack, newProgress(pack), 'winter_story_1');

    // Act
    const open = views(pack, p, MID).rewards;
    const claimed = rewardViews(ev, pack, claimReward(p, ev, 'r1', pack, MID, statsOf(pack)), MID, statsOf(pack));
    const after = views(pack, p, AFTER).rewards;
    const before = views(pack, p, BEFORE).rewards;

    // Assert
    expect(rewardLine(open[0], 'open')).toEqual({ text: '+100', tone: 'open' });
    expect(rewardLine(open[1], 'open').tone).toBe('locked');
    expect(rewardLine(open[1], 'open').text).toContain('눈길');
    expect(rewardLine(claimed[0], 'open')).toEqual({ text: '받았어요', tone: 'done' });
    expect(rewardLine(after[0], 'closed')).toEqual({ text: '기간이 끝났어요', tone: 'locked' });
    expect(rewardLine(before[0], 'soon')).toEqual({ text: '이벤트가 열리면 받을 수 있어요', tone: 'locked' });
  });
});

describe('tabCounts', () => {
  it('counts the nodes done and the rewards claimed', () => {
    // Arrange
    const pack = seasonGame(), ev = pack.events!.winter;
    const p = claimReward(seen(pack, newProgress(pack), 'winter_story_1'), ev, 'r1', pack, MID, statsOf(pack));

    // Act
    const { nodes, rewards } = views(pack, p, MID);

    // Assert
    expect(tabCounts(nodes, rewards)).toEqual({ story: { done: 1, total: 4 }, rewards: { done: 1, total: 3 } });
    expect(HUB_TABS).toEqual(['story', 'rewards']);
  });

  it('still counts a seen scene as done after the event', () => {
    const pack = seasonGame();
    const { nodes, rewards } = views(pack, seen(pack, newProgress(pack), 'winter_story_1'), AFTER);
    expect(tabCounts(nodes, rewards).story).toEqual({ done: 1, total: 4 });
  });
});

describe('claimToasts', () => {
  it('adds up the currency, then names each new title once', () => {
    const ev = seasonGame().events!.winter;
    expect(claimToasts(ev, ['r1'], [])).toEqual(['+100']);
    expect(claimToasts(ev, ['r1', 'r2'], [])).toEqual(['+300', '칭호 「눈길 개척자」를 얻었어요']);
    expect(claimToasts(ev, ['r3'], [])).toEqual(['칭호 「송년회 손님」을 얻었어요']);
  });

  it('leaves out a title the player already had (a rerun\'s)', () => {
    const ev = seasonGame().events!.winter;
    expect(claimToasts(ev, ['r2'], ['눈길 개척자'])).toEqual(['+200']);
    expect(claimToasts(ev, [], [])).toEqual([]);
  });

  it('says the title the claim put on the name plate is there now, and only that one', () => {
    const ev = seasonGame().events!.winter;
    expect(claimToasts(ev, ['r2', 'r3'], [], '눈길 개척자')).toEqual(['+200', '칭호 「눈길 개척자」를 얻어 이름판에 달았어요', '칭호 「송년회 손님」을 얻었어요']);
    expect(claimToasts(ev, ['r3'], ['눈길 개척자'], null)).toEqual(['칭호 「송년회 손님」을 얻었어요']);
  });
});

describe('hubEventList', () => {
  it('lists the other open events first, then those in their reward days, then the closed ones', () => {
    // Arrange
    const pack = seasonGame();
    pack.events!.spring = copyOf(pack, 'spring', '2027-01-02T05:00:00+09:00', '2027-01-20T05:00:00+09:00');
    pack.events!.autumn = copyOf(pack, 'autumn', '2026-10-01T05:00:00+09:00', '2026-10-15T05:00:00+09:00');
    pack.events!.summer = copyOf(pack, 'summer', '2026-12-01T05:00:00+09:00', '2027-01-03T05:00:00+09:00');

    // Act
    const list = hubEventList(pack, MID, 'winter');

    // Assert
    expect(list.map(e => [e.event.id, e.phase])).toEqual([['spring', 'open'], ['summer', 'grace'], ['autumn', 'closed']]);
  });

  it('does not list a coming event', () => {
    const pack = seasonGame();
    expect(hubEventList(pack, BEFORE, null)).toEqual([]);
  });
});

describe('hubSignature and the phase names', () => {
  it('changes when the shown event changes phase, and not as time passes within one', () => {
    const pack = seasonGame();
    expect(hubSignature(pack, MID)).toBe('winter:open');
    expect(hubSignature(pack, MID + HOUR)).toBe('winter:open');
    expect(hubSignature(pack, IN_GRACE)).toBe('winter:grace');
    expect(hubSignature(pack, AFTER)).toBe('');
    expect(hubSignature(pack, AFTER, 'winter')).toBe('winter:closed');
  });

  it('names every phase in Korean', () => {
    expect(PHASE_NAMES).toEqual({ soon: '곧 시작', open: '진행 중', grace: '보상 기간', closed: '종료' });
  });
});
