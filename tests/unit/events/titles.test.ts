// Vitest: the title the player shows with his name (src/core/titles.ts): only an earned one shows,
// choosing none takes the field out, an unearned one is refused, and the claim toast picks 을/를
// by the title's last sound.
import { describe, expect, it } from 'vitest';
import { newProgress, type Progress } from '../../../src/core/progress';
import { objectParticle, shownTitle, titleGainedText, withTitle } from '../../../src/core/titles';
import { loadTestPack } from '../fixtures/pack';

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
