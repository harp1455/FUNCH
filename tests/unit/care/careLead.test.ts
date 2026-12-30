// Vitest: 태호가 케어 방으로 이끌기 (src/core/careLead.ts, spec
// docs/superpowers/specs/2026-12-26-chapter-advance-design.md §5, critique 55): when the care lead
// is on, the care room guide card's rule line from the care actions, the config's careLead and the
// care guide's line pools in the base pack.
import { describe, expect, it } from 'vitest';
import config from '../../../data/config.json';
import { CARE_ACTIONS } from '../../../src/core/care';
import {
  CARE_GUIDE, CARE_GUIDE_POOL, CARE_GUIDE_POOLS, careCardRule, careGuideDue, careHelpText, careLeadOn, careRuleLine, type CareLead, type CareRuleAction,
} from '../../../src/core/careLead';
import { loadBasePack } from '../../../src/core/content';
import { linePool } from '../../../src/core/lines';
import { conditionChecker } from '../../../src/core/packCheck';
import { newProgress, type Progress } from '../../../src/core/progress';
import { effectiveStats } from '../../../src/core/stats';
import { defaultTuning, tuningFrom } from '../../../src/core/tuning';

const pack = loadBasePack();
/** The shipped care lead: 태호, once 「첫 과열」 has been seen. */
const LEAD = defaultTuning.careLead;
const FIRSTHEAT = 'ch1_firstheat';
const stats = (p: Progress) => (c: string) => effectiveStats(c, p, pack);
/** A new game that has seen `seen`. */
const after = (...seen: string[]): Progress => ({ ...newProgress(pack, defaultTuning), seenScenes: seen });

/** data/care_actions.json before the heat change (2026-12-26): 상담 adds the most affection, only 함께 훈련 tires. */
const TODAY: CareRuleAction[] = [
  { label: '상담', affection: 4, fatigue: -5 },
  { label: '식사 챙기기', affection: 2, fatigue: -15 },
  { label: '휴식 지시', affection: 1, fatigue: -30 },
  { label: '함께 훈련', affection: 3, fatigue: 10 },
];
const RULE_TODAY = '상담으로 가장 가까워지고, 함께 훈련은 가까워지는 만큼 열이 오른다. 과열되면 「과열 진정」으로 풀어 준다.';
const CALM = '과열되면 「과열 진정」으로 풀어 준다.';

describe('careLeadOn', () => {
  it('names 태호 after 「첫 과열」 while the care guide is unseen and guides are on', () => {
    // Arrange
    const p = after('prologue_world', 'ch1_intro', FIRSTHEAT);

    // Act / Assert
    expect(LEAD).toEqual({ char: 'taeho', requires: [{ kind: 'sceneSeen', id: FIRSTHEAT }] });
    expect(careLeadOn(LEAD, pack, p, stats(p), [], true)).toBe('taeho');
    expect(careLeadOn(LEAD, pack, p, stats(p), ['weak', 'block'], true)).toBe('taeho');
  });

  it('is off before 「첫 과열」', () => {
    // Arrange
    const p = after('prologue_world', 'ch1_intro');

    // Act / Assert
    expect(careLeadOn(LEAD, pack, p, stats(p), [], true)).toBeNull();
  });

  it('is off once the care guide is seen, with guides off, and while the seen list is not read yet', () => {
    // Arrange
    const p = after(FIRSTHEAT);

    // Act / Assert
    expect(careLeadOn(LEAD, pack, p, stats(p), [CARE_GUIDE], true)).toBeNull();
    expect(careLeadOn(LEAD, pack, p, stats(p), [], false)).toBeNull();
    expect(careLeadOn(LEAD, pack, p, stats(p), null, true)).toBeNull();
    expect(CARE_GUIDE).toBe('care');
  });

  it('is off for a companion the pack or the roster lacks, and with no lead', () => {
    // Arrange
    const p = after(FIRSTHEAT);
    const ghost: CareLead = { char: 'ghost', requires: [] };
    const outside: CareLead = { char: 'mujin', requires: [] };

    // Act / Assert: 무진 is in the pack but joins later (not on a new game's roster).
    expect(p.roster).not.toContain('mujin');
    expect(careLeadOn(ghost, pack, p, stats(p), [], true)).toBeNull();
    expect(careLeadOn(outside, pack, p, stats(p), [], true)).toBeNull();
    expect(careLeadOn(null, pack, p, stats(p), [], true)).toBeNull();
    expect(careLeadOn(undefined, pack, p, stats(p), [], true)).toBeNull();
  });

  it('follows the lead given: another companion, other conditions, or none (on at once)', () => {
    // Arrange
    const p = after(FIRSTHEAT);
    const ijun: CareLead = { char: 'ijun', requires: [{ kind: 'quest', id: 'q_ch1_hunt1' }] };

    // Act / Assert
    expect(careLeadOn(ijun, pack, p, stats(p), [], true)).toBeNull();
    expect(careLeadOn(ijun, pack, { ...p, questsDone: ['q_ch1_hunt1'] }, stats(p), [], true)).toBe('ijun');
    expect(careLeadOn({ char: 'ijun', requires: [] }, pack, p, stats(p), [], true)).toBe('ijun');
  });
});

describe('careGuideDue', () => {
  it('is due after 「첫 과열」 while the care guide is unseen and guides are on, whoever is on the roster', () => {
    // Arrange
    const p = after('prologue_world', 'ch1_intro', FIRSTHEAT);
    const outside: CareLead = { char: 'mujin', requires: LEAD.requires };

    // Act / Assert: the card only needs the condition; the lobby's call also needs the companion.
    expect(careGuideDue(LEAD, p, stats(p), [], true)).toBe(true);
    expect(careGuideDue(outside, p, stats(p), ['weak'], true)).toBe(true);
    expect(careLeadOn(outside, pack, p, stats(p), ['weak'], true)).toBeNull();
  });

  it('is not due before 「첫 과열」, so a first care room visit then neither teaches nor stores the guide', () => {
    // Arrange
    const p = after('prologue_world', 'ch1_intro');

    // Act / Assert
    expect(careGuideDue(LEAD, p, stats(p), [], true)).toBe(false);
  });

  it('is not due once seen, with guides off, before the seen list is read, with no lead, or with requires that is not a list', () => {
    // Arrange
    const p = after(FIRSTHEAT);
    const broken = { char: 'taeho' } as unknown as CareLead;

    // Act / Assert
    expect(careGuideDue(LEAD, p, stats(p), [CARE_GUIDE], true)).toBe(false);
    expect(careGuideDue(LEAD, p, stats(p), [], false)).toBe(false);
    expect(careGuideDue(LEAD, p, stats(p), null, true)).toBe(false);
    expect(careGuideDue(null, p, stats(p), [], true)).toBe(false);
    expect(careGuideDue(broken, p, stats(p), [], true)).toBe(false);
    expect(careLeadOn(broken, pack, p, stats(p), [], true)).toBeNull();
  });
});

describe('careRuleLine', () => {
  it('reads as the spec gives it for the care actions of 2026-12-26', () => {
    // Act / Assert
    expect(careRuleLine(TODAY)).toBe(RULE_TODAY);
  });

  it('stays the same once talk, meals and rest no longer move the gauge and training raises it', () => {
    // Arrange: the heat change (talk, meal and rest at 0, train above 0); it names no gauge and claims no fall.
    const heat = TODAY.map(a => ({ ...a, fatigue: a.label === '함께 훈련' ? 15 : 0 }));

    // Act / Assert
    expect(careRuleLine(heat)).toBe(RULE_TODAY);
  });

  it('follows changed numbers: another closest action, two that tire, one that tires with no affection', () => {
    // Arrange
    const meal = TODAY.map(a => (a.label === '식사 챙기기' ? { ...a, affection: 9 } : a));
    const two = TODAY.map(a => (a.label === '휴식 지시' ? { ...a, fatigue: 5 } : a));
    const three = [...two, { label: '야간 순찰', affection: 2, fatigue: 8 }];
    const cold = TODAY.map(a => (a.label === '함께 훈련' ? { ...a, affection: 0 } : a));

    // Act / Assert
    expect(careRuleLine(meal)).toBe(`식사 챙기기로 가장 가까워지고, 함께 훈련은 가까워지는 만큼 열이 오른다. ${CALM}`);
    expect(careRuleLine(two)).toBe(`상담으로 가장 가까워지고, 휴식 지시와 함께 훈련은 가까워지는 만큼 열이 오른다. ${CALM}`);
    expect(careRuleLine(three)).toBe(`상담으로 가장 가까워지고, 휴식 지시, 함께 훈련과 야간 순찰은 가까워지는 만큼 열이 오른다. ${CALM}`);
    expect(careRuleLine(cold)).toBe(`상담으로 가장 가까워지고, 함께 훈련은 열이 오른다. ${CALM}`);
  });

  it('says so when the closest action tires itself, when none tires, and with no action', () => {
    // Arrange
    const trainTop = TODAY.map(a => (a.label === '함께 훈련' ? { ...a, affection: 9 } : a));
    const restful = TODAY.map(a => ({ ...a, fatigue: Math.min(a.fatigue, 0) }));
    const both = [...trainTop.map(a => (a.label === '휴식 지시' ? { ...a, fatigue: 5 } : a))];

    // Act / Assert
    expect(careRuleLine(trainTop)).toBe(`함께 훈련으로 가장 가까워지지만 열이 오른다. ${CALM}`);
    expect(careRuleLine(both)).toBe(`함께 훈련으로 가장 가까워지지만 열이 오른다. 휴식 지시는 가까워지는 만큼 열이 오른다. ${CALM}`);
    expect(careRuleLine(restful)).toBe(`상담으로 가장 가까워진다. ${CALM}`);
    expect(careRuleLine([])).toBe(CALM);
  });

  it('names every closest action of a tie, and none when every care adds the same (the heat change)', () => {
    // Arrange: the heat change gives every action affection 4 and leaves only training above 0.
    const heatChange = TODAY.map(a => ({ ...a, affection: 4, fatigue: a.label === '함께 훈련' ? 10 : 0 }));
    const calmAll = heatChange.map(a => ({ ...a, fatigue: 0 }));
    const twoTop = TODAY.map(a => (a.label === '식사 챙기기' ? { ...a, affection: 4 } : a));
    const hotTie = TODAY.map(a => (a.label === '함께 훈련' ? { ...a, affection: 4 } : a));
    const onlyOne = [TODAY[0]!];

    // Act / Assert
    expect(careRuleLine(heatChange)).toBe(`어떤 케어든 가까워지고, 함께 훈련은 가까워지는 만큼 열이 오른다. ${CALM}`);
    expect(careRuleLine(calmAll)).toBe(`어떤 케어든 가까워진다. ${CALM}`);
    expect(careRuleLine(twoTop)).toBe(`상담과 식사 챙기기로 가장 가까워지고, 함께 훈련은 가까워지는 만큼 열이 오른다. ${CALM}`);
    expect(careRuleLine(hotTie)).toBe(`상담과 함께 훈련으로 가장 가까워지고, 함께 훈련은 가까워지는 만큼 열이 오른다. ${CALM}`);
    expect(careRuleLine(onlyOne)).toBe(`상담으로 가장 가까워진다. ${CALM}`);
  });

  it('names no closest action when none adds affection', () => {
    // Arrange
    const flat = TODAY.map(a => ({ ...a, affection: 0 }));
    const flatCold = flat.map(a => ({ ...a, fatigue: Math.min(a.fatigue, 0) }));

    // Act / Assert
    expect(careRuleLine(flat)).toBe(`함께 훈련은 열이 오른다. ${CALM}`);
    expect(careRuleLine(flatCold)).toBe(CALM);
  });

  it('builds the shipped line from data/care_actions.json without naming the gauge or a long dash', () => {
    // Act
    const line = careRuleLine(CARE_ACTIONS);
    const most = Math.max(...CARE_ACTIONS.map(a => a.affection));
    const tops = CARE_ACTIONS.filter(a => a.affection === most);

    // Assert: the closest action(s) lead, or "어떤 케어든" when every action adds the same.
    if (tops.length === CARE_ACTIONS.length) expect(line.startsWith('어떤 케어든')).toBe(true);
    else expect(line.startsWith(tops[0]!.label)).toBe(true);
    for (const a of CARE_ACTIONS.filter(x => x.fatigue > 0)) expect(line).toContain(a.label);
    expect(line.endsWith(CALM)).toBe(true);
    expect(line).not.toMatch(/피로|히트|\u2014|\u00b7/);
  });

  it('reads the line of the heat change with the shipped data: every care +4, only 함께 훈련 raises 히트 (+10)', () => {
    // Arrange: the shipped numbers this line rests on (world rules: no care lowers 히트)
    expect(CARE_ACTIONS.map(a => [a.label, a.affection, a.fatigue])).toEqual([
      ['상담', 4, 0], ['식사 챙기기', 4, 0], ['휴식 지시', 4, 0], ['함께 훈련', 4, 10],
    ]);

    // Act / Assert
    expect(careRuleLine(CARE_ACTIONS)).toBe(`어떤 케어든 가까워지고, 함께 훈련은 가까워지는 만큼 열이 오른다. ${CALM}`);
  });
});

describe('careHelpText', () => {
  /** The 도움말's 케어 item's first sentence. */
  const REFILL = '케어 기회는 토벌에서 한 번이라도 싸우고 돌아오면 다시 채워집니다(소탕 제외).';

  it('reads the help of the heat change with the shipped data/care_actions.json', () => {
    // Act
    const help = careHelpText(CARE_ACTIONS);

    // Assert: the shipped numbers (every care +4, only 함께 훈련 raises 히트) and the refill rule (core/run.ts finishRun)
    expect(help).toBe(`${REFILL} 상담·식사 챙기기·휴식 지시는 호감도만 올리고 히트는 그대로, 함께 훈련은 히트도 올립니다.`);
  });

  it('follows the data: the actions that raise 히트 and the ones that leave it, whatever their labels', () => {
    // Arrange: two that raise it, none that raises it, all that raise it, and the old numbers (a negative 히트 is never applied)
    const twoRise = CARE_ACTIONS.map(a => (a.id === 'rest' ? { ...a, fatigue: 5 } : a));
    const noneRises = CARE_ACTIONS.map(a => ({ ...a, fatigue: 0 }));
    const allRise = CARE_ACTIONS.map(a => ({ ...a, fatigue: 3 }));

    // Act / Assert
    expect(careHelpText(twoRise)).toBe(`${REFILL} 상담·식사 챙기기는 호감도만 올리고 히트는 그대로, 휴식 지시·함께 훈련은 히트도 올립니다.`);
    expect(careHelpText(noneRises)).toBe(`${REFILL} 상담·식사 챙기기·휴식 지시·함께 훈련은 호감도만 올리고 히트는 그대로 둡니다.`);
    expect(careHelpText(allRise)).toBe(`${REFILL} 상담·식사 챙기기·휴식 지시·함께 훈련은 히트도 올립니다.`);
    expect(careHelpText(TODAY)).toBe(`${REFILL} 상담·식사 챙기기·휴식 지시는 호감도만 올리고 히트는 그대로, 함께 훈련은 히트도 올립니다.`);
  });

  it('claims no affection for a group with an action that adds none, and is only the refill with no actions', () => {
    // Arrange
    const coldTrain = TODAY.map(a => (a.label === '함께 훈련' ? { ...a, affection: 0 } : a));
    const idleTalk = TODAY.map(a => (a.label === '상담' ? { ...a, affection: 0 } : a));
    const idleOnly = [{ label: '상담', affection: 0, fatigue: 0 }];

    // Act / Assert
    expect(careHelpText(coldTrain)).toBe(`${REFILL} 상담·식사 챙기기·휴식 지시는 호감도만 올리고 히트는 그대로, 함께 훈련은 히트를 올립니다.`);
    expect(careHelpText(idleTalk)).toBe(`${REFILL} 상담·식사 챙기기·휴식 지시는 히트를 바꾸지 않고, 함께 훈련은 히트도 올립니다.`);
    expect(careHelpText(idleOnly)).toBe(`${REFILL} 상담은 히트를 바꾸지 않습니다.`);
    expect(careHelpText([])).toBe(REFILL);
  });
});

describe('careCardRule', () => {
  it('is the rule line while the companion is not overheated and his line does not name 과열 진정', () => {
    // Act / Assert
    expect(careCardRule(TODAY, { overheated: false, said: '여기서 우리를 챙기면 된다.' })).toBe(RULE_TODAY);
    expect(careCardRule(TODAY, { overheated: false, said: '' })).toBe(RULE_TODAY);
  });

  it('drops the calm sentence when his line names 과열 진정 already', () => {
    // Act / Assert
    expect(careCardRule(TODAY, { overheated: false, said: '넘치면 「과열 진정」이다.' })).toBe('상담으로 가장 가까워지고, 함께 훈련은 가까워지는 만큼 열이 오른다.');
    expect(careCardRule(TODAY, { overheated: false, said: '넘치면 「과열\u00a0진정」이다.' })).toBe('상담으로 가장 가까워지고, 함께 훈련은 가까워지는 만큼 열이 오른다.');
    expect(careCardRule([], { overheated: false, said: '넘치면 「과열 진정」이다.' })).toBe('');
  });

  it('is only the calm sentence while he is overheated (the action buttons are hidden), or nothing when his line says it', () => {
    // Act / Assert
    expect(careCardRule(TODAY, { overheated: true, said: '여기서 우리를 챙기면 된다.' })).toBe(CALM);
    expect(careCardRule(TODAY, { overheated: true, said: '넘치면 「과열 진정」으로 풀어 줘.' })).toBe('');
  });
});

describe('the care lead in the config and the base pack', () => {
  it('names a companion and a condition the base pack has', () => {
    // Act / Assert
    expect(Object.keys(pack.characters)).toContain(config.careLead.char);
    expect(conditionChecker(pack)('config.careLead', LEAD.requires)).toEqual([]);
    expect(pack.scenes[FIRSTHEAT].kind).toBe('story');
  });

  it('is read from a given config, else from the shipped one, as a copy', () => {
    // Arrange
    const given = { char: 'ijun', requires: [{ kind: 'quest', id: 'q_ch1_hunt1' }] };

    // Act
    const t = tuningFrom({ meta: { startChapter: 'ch1' }, careLead: given });
    const missing = tuningFrom({ meta: { startChapter: 'ch1' } });

    // Assert
    expect(t.careLead).toEqual(given);
    expect(missing.careLead).toEqual(config.careLead);
    expect(missing.careLead).not.toBe(defaultTuning.careLead);
  });

  it('has both care guide pools in the base pack, with lines 태호 says', () => {
    // Act / Assert
    expect(CARE_GUIDE_POOLS).toEqual(['guide_lobby_care', 'guide_care']);
    for (const id of CARE_GUIDE_POOLS) {
      const lines = linePool(pack, id);
      expect(lines.length, id).toBeGreaterThan(0);
      expect(lines.every(l => l.speaker === '태호'), id).toBe(true);
    }
    expect(CARE_GUIDE_POOL).toEqual({ lobby: 'guide_lobby_care', room: 'guide_care' });
  });

  it('keeps the care room lines true before and after the heat change: no gauge named, no long dash', () => {
    // Act
    const lines = linePool(pack, CARE_GUIDE_POOL.room).map(l => l.text);

    // Assert: the gauge reads 피로도 today and 히트 after the heat thread; the rule line says the rest.
    expect(lines.length).toBeGreaterThan(0);
    for (const text of lines) expect(text).not.toMatch(/피로|히트|\u2014|\u00b7/);
  });
});
