// Vitest: plain-Korean condition text (docs/ui/ui-direction.md §3.12) and the gallery's three
// states (R11): seen, unlocked-but-unseen (NEW), locked with the missing conditions listed.
import { describe, expect, it } from 'vitest';
import { eventTime } from '../../../src/core/events';
import { mergePacks } from '../../../src/core/packMerge';
import { loadTestPack } from '../fixtures/pack';
import { loadSeasonPack } from '../fixtures/season';
import { evaluate } from '../../../src/core/conditions';
import { loadBasePack } from '../../../src/core/content';
import { galleryVisible } from '../../../src/core/eventViews';
import { galleryEntries, galleryHasNew, newlyUnlocked, nextAffectionGoal, onRoster } from '../../../src/core/gallery';
import { describeCondition, formatCondition, modsLine, questTitle, runSummary, sceneTitle, skillEffect, tagName } from '../../../src/core/labels';
import { newProgress, type Progress } from '../../../src/core/progress';
import { effectiveStats } from '../../../src/core/stats';
import type { Condition, ContentPack, StatBlock } from '../../../src/core/types';

const pack = loadTestPack();
/** The event clock's moment for a pack with no season events: any moment reads the same. */
const NO_EVENTS_NOW = Date.UTC(2027, 0, 1);
const statsFor = (pk: ContentPack, p: Progress) => (char: string) => effectiveStats(char, p, pk);
const describe1 = (c: Condition, p: Progress = newProgress(pack), pk: ContentPack = pack) =>
  describeCondition(c, pk, p, statsFor(pk, p));

describe('runSummary', () => {
  it('counts the run\'s battles from the data and names the augment pick between them', () => {
    expect(runSummary(pack.runs.ch1_hunt1)).toBe(`토벌 ${pack.runs.ch1_hunt1.battles.length}판 · 판 사이 증강`);
    expect(runSummary({ battles: [['slime'], ['wolf']], augmentChoices: 3 })).toBe('토벌 2판 · 판 사이 증강');
  });

  it('leaves out the augment pick when there is none (one battle, or no augment offered)', () => {
    expect(runSummary({ battles: [['slime']], augmentChoices: 3 })).toBe('토벌 1판');
    expect(runSummary({ battles: [['slime'], ['wolf']], augmentChoices: 0 })).toBe('토벌 2판');
  });
});

describe('sceneTitle / questTitle', () => {
  it('names an adult scene by its character and stage', () => {
    expect(sceneTitle(pack, 'kai_adult_1')).toBe('카이 · 1단계');
  });

  it('names a story scene by its chapter and episode number', () => {
    expect(sceneTitle(pack, 'ch1_intro')).toBe('제1장 1화');
  });

  it('names a quest by the chapter whose run completes it', () => {
    expect(questTitle(pack, 'q_ch1_hunt1')).toBe('제1장 토벌');
  });

  it('numbers the runs when a chapter has more than one', () => {
    const pk = structuredClone(pack);
    pk.runs.ch1_hunt2 = { ...structuredClone(pk.runs.ch1_hunt1), id: 'ch1_hunt2', completesQuest: 'q_ch1_hunt2' };
    pk.chapters.ch1.nodes.push({ id: 'n9', type: 'run', ref: 'ch1_hunt2', requires: [] });
    expect(questTitle(pk, 'q_ch1_hunt1')).toBe('제1장 토벌 1');
    expect(questTitle(pk, 'q_ch1_hunt2')).toBe('제1장 토벌 2');
  });

  it('falls back to the id when the data says nothing more', () => {
    expect(questTitle(pack, 'q_unknown')).toBe('q_unknown');
    expect(sceneTitle(pack, 'nope')).toBe('nope');
  });

  it('puts a story scene\'s script title after its chapter and episode (critique 47)', () => {
    // Arrange
    const pk = structuredClone(pack);
    pk.scriptTitles = { [pk.scenes.ch1_intro.script]: '발령' };

    // Act
    const title = sceneTitle(pk, 'ch1_intro');

    // Assert
    expect(title).toBe('제1장 1화 「발령」');
  });

  it('names a scene outside any chapter by its script title, and lets a title in the data win', () => {
    // Arrange
    const pk = structuredClone(pack);
    pk.scenes.side = { ...structuredClone(pk.scenes.ch1_intro), id: 'side', script: 'side_script' };
    pk.scenes.named = { ...structuredClone(pk.scenes.ch1_intro), id: 'named', script: 'side_script', title: '프롤로그' };
    pk.scriptTitles = { side_script: '세계 소개' };

    // Act / Assert
    expect(sceneTitle(pk, 'side')).toBe('세계 소개');
    expect(sceneTitle(pk, 'named')).toBe('프롤로그');
  });

  it('keeps a chapter\'s numbering for a story scene in it, whatever title the data gives the scene', () => {
    // Arrange
    const pk = structuredClone(pack);
    pk.scenes.ch1_intro.title = '귀환';
    pk.scriptTitles = { [pk.scenes.ch1_intro.script]: '발령' };

    // Act / Assert
    expect(sceneTitle(pk, 'ch1_intro')).toBe('제1장 1화 「발령」');
    pk.scriptTitles = {};
    expect(sceneTitle(pk, 'ch1_intro')).toBe('제1장 1화');
  });
});

describe('describeCondition / formatCondition', () => {
  it('writes a quest condition in plain Korean', () => {
    const v = describe1({ kind: 'quest', id: 'q_ch1_hunt1' });
    expect(v).toEqual({ text: '퀘스트: 제1장 토벌 완료', met: false });
    expect(formatCondition(v)).toBe('퀘스트: 제1장 토벌 완료');
  });

  it('writes an affection condition with the current value while unmet', () => {
    const p = { ...newProgress(pack), affection: { ...newProgress(pack).affection, kai: 5 } };
    const v = describe1({ kind: 'affection', char: 'kai', gte: 10 }, p);
    expect(v).toEqual({ text: '카이 호감도 10 이상', met: false, progress: { ratio: 0.5, current: '5', target: '10' } });
    expect(formatCondition(v)).toBe('카이 호감도 10 이상 (현재 5)');
  });

  it('drops the current value once a numeric condition is met', () => {
    const p = { ...newProgress(pack), affection: { ...newProgress(pack).affection, kai: 12 } };
    const v = describe1({ kind: 'affection', char: 'kai', gte: 10 }, p);
    expect(v.met).toBe(true);
    expect(v.progress?.ratio).toBe(1);
    expect(formatCondition(v)).toBe('카이 호감도 10 이상');
  });

  it('names stats in Korean, and crit and reflect as percentages', () => {
    expect(formatCondition(describe1({ kind: 'stat', char: 'kai', stat: 'atk', gte: 25 }))).toBe('카이 공격력 25 이상 (현재 18)');
    expect(formatCondition(describe1({ kind: 'stat', char: 'kai', stat: 'hp', gte: 110 }))).toBe('카이 최대 체력 110 이상 (현재 100)');
    expect(formatCondition(describe1({ kind: 'stat', char: 'kai', stat: 'crit', gte: 0.1 }))).toBe('카이 치명타율 10% 이상 (현재 5%)');
  });

  it('writes a seen-scene condition with the scene title', () => {
    expect(describe1({ kind: 'sceneSeen', id: 'kai_adult_1' }).text).toBe('결속 장면: 카이 · 1단계 열람');
    expect(describe1({ kind: 'sceneSeen', id: 'ch1_intro' }).text).toBe('이야기: 제1장 1화 열람');
  });

  it('writes a flag condition from the scene or choice that sets it', () => {
    const pk = structuredClone(pack);
    pk.scenes.ch1_intro.onComplete.setFlags = ['met_kai'];
    const choice = pk.scripts.ch1_intro.find((l) => l.choice)!.choice!;
    choice[0].set = ['said_yes'];
    expect(describe1({ kind: 'flag', id: 'met_kai' }, newProgress(pk), pk).text).toBe('이야기: 제1장 1화 열람');
    expect(describe1({ kind: 'flag', id: 'said_yes' }, newProgress(pk), pk).text).toBe('이야기: 제1장 1화의 선택');
    expect(describe1({ kind: 'flag', id: 'orphan' }, newProgress(pk), pk).text).toBe('조건: orphan');
  });
});

describe('describeCondition agrees with evaluate', () => {
  // A locked node or card lists its missing conditions from describeCondition's `met`, while its
  // state comes from evaluate: the two must never disagree (an empty "missing" list on a locked
  // row would have nothing to show).
  const conds: Condition[] = [
    { kind: 'quest', id: 'q_ch1_hunt1' },
    { kind: 'flag', id: 'met_kai' },
    { kind: 'sceneSeen', id: 'ch1_intro' },
    { kind: 'affection', char: 'kai', gte: 10 },
    { kind: 'stat', char: 'kai', stat: 'atk', gte: 25 },
  ];
  const base = newProgress(pack);
  const done: Progress = {
    ...base, questsDone: ['q_ch1_hunt1'], flags: ['met_kai'], seenScenes: ['ch1_intro'],
    affection: { ...base.affection, kai: 10 }, upgradeLevels: { kai: { atk: 99 } },
  };

  it('for every kind of condition, met and unmet', () => {
    for (const p of [base, done]) {
      const statsOf = statsFor(pack, p);
      for (const c of conds) {
        expect(describeCondition(c, pack, p, statsOf).met, c.kind).toBe(evaluate([c], p, statsOf).ok);
      }
    }
    expect(conds.every((c) => describeCondition(c, pack, done, statsFor(pack, done)).met)).toBe(true);
  });

  it('judges a stat condition by the injected statsOf alone, as evaluate does', () => {
    const c: Condition = { kind: 'stat', char: 'guest', stat: 'atk', gte: 25 };
    const statsOf = (): StatBlock => ({ ...pack.characters.kai.base, atk: 30 });
    expect(evaluate([c], base, statsOf).ok).toBe(true);
    expect(describeCondition(c, pack, base, statsOf)).toMatchObject({ met: true, progress: { current: '30', target: '25' } });
  });
});

describe('galleryEntries', () => {
  it('lists every adult scene, grouped by character in roster order, then by stage', () => {
    const ids = galleryEntries(pack, newProgress(pack), statsFor(pack, newProgress(pack))).map((e) => e.id);
    expect(ids).toEqual(['kai_adult_1', 'kai_adult_2']);
  });

  it('locks a scene on a fresh save and lists what is missing', () => {
    const p = newProgress(pack);
    const e = galleryEntries(pack, p, statsFor(pack, p)).find((x) => x.id === 'kai_adult_1')!;
    expect(e.state).toBe('locked');
    expect(e.title).toBe('카이 · 1단계');
    expect(e.char).toBe('kai');
    expect(e.conditions.filter((c) => !c.met).map(formatCondition)).toEqual([
      '퀘스트: 제1장 토벌 완료',
      '카이 호감도 10 이상 (현재 0)',
    ]);
  });

  it('marks a scene NEW once its conditions are met and it has not been seen', () => {
    const base = newProgress(pack);
    const p = { ...base, questsDone: ['q_ch1_hunt1'], affection: { ...base.affection, kai: 10 } };
    const entries = galleryEntries(pack, p, statsFor(pack, p));
    expect(entries.find((x) => x.id === 'kai_adult_1')!.state).toBe('new');
    expect(galleryHasNew(entries)).toBe(true);
  });

  it('marks a seen scene seen, whatever its conditions now say', () => {
    const p = { ...newProgress(pack), seenScenes: ['kai_adult_1'] };
    const entries = galleryEntries(pack, p, statsFor(pack, p));
    expect(entries.find((x) => x.id === 'kai_adult_1')!.state).toBe('seen');
    expect(galleryHasNew(entries)).toBe(false);
  });
});

describe('onRoster', () => {
  it('keeps the scenes of members on the roster and those with no known character, in order', () => {
    // Arrange
    const entries = [{ id: 'a', char: 'kai' }, { id: 'b', char: 'ren' }, { id: 'c', char: null }, { id: 'd', char: 'kai' }];

    // Act
    const kept = onRoster(entries, { roster: ['kai'] });

    // Assert
    expect(kept.map((e) => e.id)).toEqual(['a', 'c', 'd']);
  });

  it('counts the base pack\'s scenes as the gallery lists them: 무진\'s three only once he has joined', () => {
    // Arrange: the lobby's 회상 tile reads "해금 x / n" off this list, as the gallery screen does.
    const base = loadBasePack();
    const fresh = newProgress(base);
    const joined = { ...fresh, roster: [...fresh.roster, 'mujin'], affection: { ...fresh.affection, mujin: 0 } };
    const listed = (p: Progress) => onRoster(galleryVisible(galleryEntries(base, p, statsFor(base, p)), base, p, NO_EVENTS_NOW), p);

    // Act / Assert
    expect(fresh.roster).toEqual(['taeho', 'ijun']);
    expect(galleryEntries(base, fresh, statsFor(base, fresh))).toHaveLength(9);
    expect(listed(fresh).map((e) => e.id)).toEqual(['taeho_adult_1', 'taeho_adult_2', 'taeho_adult_3', 'ijun_adult_1', 'ijun_adult_2', 'ijun_adult_3']);
    expect(listed(joined)).toHaveLength(9);
  });
});

describe('nextAffectionGoal', () => {
  it('is the lowest affection threshold above the current value', () => {
    const p = newProgress(pack);
    expect(nextAffectionGoal(pack, p, 'kai', NO_EVENTS_NOW)).toBe(10);
  });

  it('is null when no scene asks for more affection', () => {
    const base = newProgress(pack);
    const p = { ...base, affection: { ...base.affection, kai: 10 } };
    expect(nextAffectionGoal(pack, p, 'kai', NO_EVENTS_NOW)).toBeNull();
    expect(nextAffectionGoal(pack, base, 'ren', NO_EVENTS_NOW)).toBeNull();
  });

  it('counts a season scene\'s threshold only while its event is open', () => {
    // Arrange: the season's adult scene asks kai's affection 99; the player has 50 (past every regular threshold).
    const season = mergePacks([loadTestPack(), loadSeasonPack()]);
    season.scenes.minho_adult_1.requires = [{ kind: 'affection', char: 'kai', gte: 99 }];
    const base = newProgress(season);
    const p = { ...base, affection: { ...base.affection, kai: 50 } };
    const opens = eventTime(season.events!.winter.opens), closes = eventTime(season.events!.winter.closes);
    const day = 86_400_000;

    // Act
    const during = nextAffectionGoal(season, p, 'kai', opens + day);
    const before = nextAffectionGoal(season, p, 'kai', opens - day);
    const after = nextAffectionGoal(season, p, 'kai', closes + 30 * day);

    // Assert
    expect(during).toBe(99);
    expect(before).toBeNull();
    expect(after).toBeNull();
  });
});

describe('newlyUnlocked', () => {
  const entries = (p: Progress) => galleryEntries(pack, p, statsFor(pack, p));

  it('lists the scenes locked before and open after, in gallery order', () => {
    const base = newProgress(pack);
    const before = { ...base, affection: { ...base.affection, kai: 10 } };
    const after = { ...before, questsDone: ['q_ch1_hunt1'] };
    expect(newlyUnlocked(entries(before), entries(after)).map((e) => e.id)).toEqual(['kai_adult_1']);
  });

  it('is empty when nothing changed state', () => {
    const p = newProgress(pack);
    expect(newlyUnlocked(entries(p), entries({ ...p, questsDone: ['q_ch1_hunt1'] }))).toEqual([]);
  });
});

describe('tagName / skillEffect', () => {
  it('names the base pack augment tags in Korean and falls back to the id', () => {
    expect(tagName('body')).toBe('신체');
    expect(tagName('weapon')).toBe('무기');
    expect(tagName('made_up')).toBe('made_up');
  });

  it('says whom a skill reaches and what it does', () => {
    expect(skillEffect(pack.skills.kai_strike)).toBe('적 1명 · 피해');
    expect(skillEffect(pack.skills.ren_heal)).toBe('아군 1명 · 회복');
    expect(skillEffect(pack.skills.kai_guard)).toBe('자신 · 방어');
    expect(skillEffect({ ...pack.skills.kai_strike, target: 'allEnemies' })).toBe('적 전체 · 피해');
  });
});

describe('modsLine', () => {
  it('lists an augment stat changes in mod order, percentages for crit and reflect', () => {
    expect(modsLine(pack.augments.war_cry)).toBe('공격력 +3 · 속도 +2');
    expect(modsLine({ mods: { crit: 0.08, hp: -5 } })).toBe('치명타율 +8% · 최대 체력 -5');
  });
});
