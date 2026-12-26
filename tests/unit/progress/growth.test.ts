// Vitest: levels, learned skills and traits (spec 2026-12-22-battle-break §5).
import { describe, expect, it } from 'vitest';
import { loadBasePack } from '../../../src/core/content';
import { battleKit, effectLine, learnList, learnText, learnedSkills, levelOf, levelView, newlyLearned, nextLearns, trainedOf } from '../../../src/core/growth';
import { newProgress } from '../../../src/core/progress';
import { effectiveStats } from '../../../src/core/stats';
import { defaultTuning } from '../../../src/core/tuning';

const pack = loadBasePack();
const tuning = { ...defaultTuning, levelMax: 5, levelExpBase: 60, levelExpStep: 30, levelGrowth: 0.1 };
const save = (exp: number, trained = 0) => {
  const p = newProgress(pack);
  p.exp.taeho = exp;
  if (trained) p.upgradeLevels.taeho = { hp: trained };
  return p;
};

describe('levels', () => {
  it('take levelExpBase, then levelExpStep more each, up to levelMax', () => {
    expect(levelView(0, tuning)).toEqual({ level: 1, have: 0, need: 60 });
    expect(levelView(60, tuning)).toEqual({ level: 2, have: 0, need: 90 });
    expect(levelView(149, tuning)).toEqual({ level: 2, have: 89, need: 90 });
    expect(levelView(99999, tuning)).toEqual({ level: 5, have: 0, need: 0 });
    expect(levelOf(save(60), 'ijun', tuning)).toBe(1);
  });

  it('grow the base hp, atk and def, not the rest', () => {
    const base = pack.characters.taeho.base;
    const s = effectiveStats('taeho', save(150), pack, {}, tuning); // level 3
    expect(s).toEqual({ ...base, hp: base.hp + 26, atk: base.atk + 3, def: base.def + 2 });
    expect(effectiveStats('taeho', save(0), pack, {}, tuning)).toEqual(base);
  });

  it('give each level at least levelGrowthMin of hp, atk and def, so a level always shows (critique 44)', () => {
    // Arrange: 3% of 태호's base atk and def rounds to nothing
    const real = { ...tuning, levelGrowth: 0.03, levelGrowthMin: 1 };
    const base = pack.characters.taeho.base;

    // Act
    const two = effectiveStats('taeho', save(60), pack, {}, real);
    const five = effectiveStats('taeho', save(99999), pack, {}, real);

    // Assert
    expect(two).toEqual({ ...base, hp: base.hp + Math.max(1, Math.round(base.hp * 0.03)), atk: base.atk + 1, def: base.def + 1 });
    expect([five.atk - base.atk, five.def - base.def]).toEqual([4, 4]);
  });
});

describe('learning', () => {
  it('태호 reaches level 3, and so his fourth skill, with chapter 1\'s first two hunts, and level 5 with all four (critique 21)', () => {
    // Arrange: chapter 1's hunts in order, each won once. Before 찜질방 (spec 2026-12-26-chapter-advance-design
    // §3, "찜질방 태호·이준 3, 야구장 3~4") come 머슬팩토리 and 재개발 구역.
    const hunts = pack.chapters.ch1.nodes.filter((n) => n.type === 'run').map((n) => pack.runs[n.ref]);
    const expOf = (list: typeof hunts) => list.reduce((sum, r) => sum + (r.rewards.exp ?? 0), 0);
    const beforeSauna = hunts.slice(0, hunts.findIndex((r) => r.id === 'ch1_sauna'));

    // Act / Assert
    expect(hunts.map((r) => r.id)).toEqual(['ch1_hunt1', 'ch1_mujin', 'ch1_sauna', 'ch1_ballpark']);
    expect(levelOf(save(expOf(beforeSauna)), 'taeho', defaultTuning)).toBe(3);
    expect(learnedSkills('taeho', save(expOf(beforeSauna)), pack, defaultTuning)).toContain('taeho_backdraft');
    expect(levelOf(save(expOf(hunts.slice(0, 3))), 'taeho', defaultTuning)).toBe(4);
    expect(levelOf(save(expOf(hunts)), 'taeho', defaultTuning)).toBe(5);
  });

  it('태호 learns 내화 at level 2, his fourth skill at level 3, and 구조 본능 from 강화', () => {
    expect(battleKit('taeho', save(0), pack, tuning)).toEqual({ skills: pack.characters.taeho.skills, perks: {}, resist: {} });
    expect(battleKit('taeho', save(60), pack, tuning).resist).toEqual({ fire: 0.6 });
    expect(learnedSkills('taeho', save(150), pack, tuning)).toEqual([...pack.characters.taeho.skills, 'taeho_backdraft']);
    expect(trainedOf(save(0, 5), 'taeho')).toBe(5);
    expect(battleKit('taeho', save(0, 5), pack, tuning).perks).toEqual({ coverHeal: 0.06 });
  });

  it('lists what is ahead, and says what a hunt or a 강화 just taught', () => {
    const list = learnList('taeho', save(60), pack, tuning);
    expect(list.map((l) => [l.name, l.learned])).toEqual([['구조 본능', false], ['내화', true], ['맞불', false], ['마지막까지', false]]);
    expect(list.map((l) => learnText(l.at))).toEqual(['강화 5단계', '레벨 2', '레벨 3', '레벨 6']);
    expect(newlyLearned('taeho', save(0), save(60), pack, tuning).map((l) => l.name)).toEqual(['내화']);
    expect(newlyLearned('taeho', save(60), save(60), pack, tuning)).toEqual([]);
  });
});

describe('what the growth panel says', () => {
  it('a small cell shows the last sentence of a text: what it does', () => {
    expect(effectLine('구조대 시절부터 불에는 이골이 났다. 불 공격을 60% 덜 받는다.')).toBe('불 공격을 60% 덜 받는다.');
    expect(effectLine('막기 성공 때 반격한다.')).toBe('막기 성공 때 반격한다.');
    expect(effectLine('')).toBe('');
  });

  it('names what comes next by level and by 강화, and nothing once all is learned', () => {
    const list = learnList('taeho', save(0), pack, tuning);
    const next = nextLearns('taeho', save(0), pack, tuning);
    expect(next.level?.at.level).toBe(Math.min(...list.filter((l) => !l.at.trained).map((l) => l.at.level!)));
    expect(next.trained?.at.trained).toBe(Math.min(...list.filter((l) => l.at.trained).map((l) => l.at.trained!)));
    const top = { ...defaultTuning };
    expect(nextLearns('taeho', save(999999, 99), pack, top)).toEqual({ level: null, trained: null });
  });
});
