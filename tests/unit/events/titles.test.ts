// Vitest: the title the player shows with his name (src/core/titles.ts): only an earned one shows,
// choosing none takes the field out, an unearned one is refused, a first title goes on the plate
// by itself after a claim, the picker's rows, and the claim toast picks 을/를 by the title's last
// sound.
import { describe, expect, it } from 'vitest';
import { newProgress, type Progress } from '../../../src/core/progress';
import { claimAll, claimReward, eventTime } from '../../../src/core/events';
import { mergePacks } from '../../../src/core/packMerge';
import {
  TITLE_NONE_TEXT, objectParticle, shownTitle, titleAfterClaim, titleChoices, titleGainedText, titleShownText, withTitle,
} from '../../../src/core/titles';
import type { ContentPack, StatBlock } from '../../../src/core/types';
import { loadTestPack } from '../fixtures/pack';
import { loadSeasonPack } from '../fixtures/season';

/** The fixture pack with the season pack installed over it. */
const seasonGame = (): ContentPack => mergePacks([loadTestPack(), loadSeasonPack()]);
/** A moment while the fixture's event is open. */
const MID = eventTime('2027-01-04T05:00:00+09:00');
/** Base stats: what a stat condition is judged on here. */
const statsOf = (pack: ContentPack) => (c: string): StatBlock =>
  pack.characters[c]?.base ?? { hp: 0, atk: 0, def: 0, spd: 0, crit: 0, reflect: 0 };
/** A new game in the season pack that has done everything the event's rewards ask for. */
function readyToClaim(pack: ContentPack): Progress {
  return { ...newProgress(pack), seenScenes: ['winter_story_1', 'winter_story_2'], questsDone: ['q_winter_hunt'] };
}

/** A new game that has earned `titles`. */
function earned(...titles: string[]): Progress {
  return { ...newProgress(loadTestPack()), titles };
}

describe('shownTitle', () => {
  it('is none on a new game and on a save that never chose one', () => {
    expect(shownTitle(newProgress(loadTestPack()))).toBeNull();
    expect(shownTitle(earned('눈길 개척자'))).toBeNull();
  });

  it('is the chosen title when the player has earned it', () => {
    expect(shownTitle({ ...earned('눈길 개척자', '송년회 손님'), title: '송년회 손님' })).toBe('송년회 손님');
  });

  it('is none when the chosen title is not among the earned ones', () => {
    expect(shownTitle({ ...earned('눈길 개척자'), title: '송년회 손님' })).toBeNull();
    expect(shownTitle({ ...newProgress(loadTestPack()), title: '송년회 손님' })).toBeNull();
  });
});

describe('withTitle', () => {
  it('shows an earned title, without changing the progress it was given', () => {
    // Arrange
    const p = earned('눈길 개척자');
    const before = structuredClone(p);

    // Act
    const next = withTitle(p, '눈길 개척자');

    // Assert
    expect(next.title).toBe('눈길 개척자');
    expect(shownTitle(next)).toBe('눈길 개척자');
    expect(p).toStrictEqual(before);
  });

  it('takes the field out for none, so the save looks as it did before titles', () => {
    const next = withTitle({ ...earned('눈길 개척자'), title: '눈길 개척자' }, null);
    expect('title' in next).toBe(false);
    expect(shownTitle(next)).toBeNull();
  });

  it('refuses a title the player has not earned', () => {
    expect(() => withTitle(earned('눈길 개척자'), '송년회 손님')).toThrow("withTitle: '송년회 손님' is not an earned title");
  });
});

describe('objectParticle and titleGainedText', () => {
  it('uses 를 after a vowel and 을 after a final consonant', () => {
    expect(objectParticle('개척자')).toBe('를');
    expect(objectParticle('송년회 손님')).toBe('을');
    expect(objectParticle('눈길')).toBe('을');
  });

  it('reads a final digit as Korean does, and falls back to both for anything else', () => {
    expect(objectParticle('시즌 1')).toBe('을');
    expect(objectParticle('시즌 2')).toBe('를');
    expect(objectParticle('MVP')).toBe('을(를)');
  });

  it('says a claimed title in one short line', () => {
    expect(titleGainedText('눈길 개척자')).toBe('칭호 「눈길 개척자」를 얻었어요');
    expect(titleGainedText('송년회 손님')).toBe('칭호 「송년회 손님」을 얻었어요');
  });
});

describe('titleAfterClaim', () => {
  it('puts the first title a claim earns on the plate when the player showed none', () => {
    // Arrange
    const pack = seasonGame(), ev = pack.events!.winter, before = readyToClaim(pack);
    const { progress: after } = claimAll(before, ev, pack, MID, statsOf(pack));

    // Act
    const next = titleAfterClaim(before, after);

    // Assert
    expect(after.titles).toEqual(['눈길 개척자', '송년회 손님']);
    expect(shownTitle(next)).toBe('눈길 개척자');
    expect(next).toStrictEqual({ ...after, title: '눈길 개척자' });
  });

  it('keeps the title the player shows when a claim earns another', () => {
    // Arrange
    const pack = seasonGame(), ev = pack.events!.winter;
    const before = { ...readyToClaim(pack), titles: ['가을 손님'], title: '가을 손님' };
    const after = claimReward(before, ev, 'r3', pack, MID, statsOf(pack));

    // Act
    const next = titleAfterClaim(before, after);

    // Assert
    expect(next).toBe(after);
    expect(shownTitle(next)).toBe('가을 손님');
  });

  it('changes nothing for a claim that earns no title', () => {
    const pack = seasonGame(), before = readyToClaim(pack);
    const after = claimReward(before, pack.events!.winter, 'r1', pack, MID, statsOf(pack));
    expect(titleAfterClaim(before, after)).toBe(after);
  });

  it('treats a chosen title the save no longer holds as none, so the new one shows', () => {
    const pack = seasonGame(), before = { ...readyToClaim(pack), title: '사라진 칭호' };
    const after = claimReward(before, pack.events!.winter, 'r3', pack, MID, statsOf(pack));
    expect(shownTitle(titleAfterClaim(before, after))).toBe('송년회 손님');
  });
});

describe('titleChoices', () => {
  it('offers only none, marked current, before any title is earned', () => {
    expect(titleChoices(newProgress(loadTestPack()), loadTestPack())).toEqual([{ title: null, text: TITLE_NONE_TEXT, from: null, current: true }]);
  });

  it('lists the earned titles in the order earned, each with its event, the shown one current', () => {
    // Arrange
    const pack = seasonGame();
    const p = { ...earned('송년회 손님', '눈길 개척자', '옛 칭호'), title: '눈길 개척자' };

    // Act
    const rows = titleChoices(p, pack);

    // Assert
    expect(rows).toEqual([
      { title: null, text: '칭호 없음', from: null, current: false },
      { title: '송년회 손님', text: '송년회 손님', from: '겨울 지부 송년회', current: false },
      { title: '눈길 개척자', text: '눈길 개척자', from: '겨울 지부 송년회', current: true },
      { title: '옛 칭호', text: '옛 칭호', from: null, current: false },
    ]);
  });

  it('marks none current when the chosen title is not among the earned ones', () => {
    const rows = titleChoices({ ...earned('눈길 개척자'), title: '송년회 손님' }, seasonGame());
    expect(rows.filter((r) => r.current).map((r) => r.title)).toEqual([null]);
  });
});

describe('titleShownText', () => {
  it('says the title is on the name plate, with the particle for its last sound', () => {
    expect(titleShownText('눈길 개척자')).toBe('칭호 「눈길 개척자」를 얻어 이름판에 달았어요');
    expect(titleShownText('송년회 손님')).toBe('칭호 「송년회 손님」을 얻어 이름판에 달았어요');
  });
});
