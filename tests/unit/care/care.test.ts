// 케어, 히트 (Progress.fatigue), 과열 and the line pools (spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md §1-§4).
import { describe, expect, it } from 'vitest';
import actions from '../../../data/care_actions.json';
import {
  CARE_ACTIONS, HEAT_WORDS, addFatigue, applyCare, battleFatigue, bondScene, calmOverheat, careLock, heatLevel, isOverheated, newlyOverheated,
  overheatedIds, sortieParty,
} from '../../../src/core/care';
import { HEAT_TONE } from '../../../src/ui/marks';
import { linePool, pickGreeter, pickLine, poolId, wordOf } from '../../../src/core/lines';
import { completeScene, newProgress, type Progress } from '../../../src/core/progress';
import { addRunFatigue, finishRun, foughtBattle, startRun } from '../../../src/core/run';
import { applySettings, parseSettings, SOUNDS } from '../../../src/core/settings';
import { effectiveStats } from '../../../src/core/stats';
import { defaultTuning, type Tuning } from '../../../src/core/tuning';
import type { BattleState } from '../../../src/core/battle';
import type { ContentPack, ScriptLine } from '../../../src/core/types';
import { eventTime } from '../../../src/core/events';
import { mergePacks } from '../../../src/core/packMerge';
import { loadTestPack } from '../fixtures/pack';
import { loadSeasonPack } from '../fixtures/season';

const T: Tuning = { ...defaultTuning, overheatAt: 100, fatigueBattle: 12, fatigueUlt: 6, fatigueKo: 10, careMax: 3, overheatAffection: 6, partyMax: 5 };
const pack = loadTestPack();
/** The event clock's moment for a pack with no season events: any moment reads the same. */
const NO_EVENTS_NOW = Date.UTC(2027, 0, 1);
const fresh = (): Progress => newProgress(pack, T);
const stats = (p: Progress) => (c: string) => effectiveStats(c, p, pack);
const unit = (uid: string, defId: string, side: 'ally' | 'enemy', hp: number) => ({
  uid, defId, side, hp, stats: { hp: 100, atk: 1, def: 1, spd: 1, crit: 0, reflect: 0 }, cooldowns: {}, guard: false, patternStep: 0, ult: 0,
});
/** A fixed counter for pickLine / pickGreeter: returns the values in turn. */
const seq = (...v: number[]): (() => number) => { let i = 0; return () => v[i++ % v.length]; };

describe('care data', () => {
  it('lists the care actions of data/care_actions.json in order, each with a label', () => {
    expect(CARE_ACTIONS.map(a => a.id)).toEqual(actions.actions.map(a => a.id));
    for (const a of CARE_ACTIONS) expect(a.label.length).toBeGreaterThan(0);
  });

  it('no care action lowers 히트: food, rest and talk never calm it (only 함께 훈련 raises it)', () => {
    for (const a of CARE_ACTIONS) expect(a.fatigue, a.id).toBeGreaterThanOrEqual(0);
    expect(CARE_ACTIONS.filter(a => a.fatigue > 0).map(a => a.id)).toEqual(['train']);
  });
});

describe('fatigue', () => {
  it('a new game starts with nobody tired and every care chance', () => {
    const p = fresh();
    expect(p.fatigue).toEqual({});
    expect(p.careLeft).toBe(T.careMax);
  });

  it('a battle tires each ally who fought: base, per ultimate, more when he fell; enemies none', () => {
    const s: Pick<BattleState, 'units' | 'log'> = {
      units: [unit('a0', 'kai', 'ally', 50), unit('a1', 'ren', 'ally', 0), unit('e0', 'slime', 'enemy', 0)],
      log: [{ t: 'ultimate', src: 'a0' }, { t: 'damage', src: 'a0', dst: 'e0', amount: 5 }, { t: 'ultimate', src: 'a0' }],
    };
    expect(battleFatigue(s, T)).toEqual({ kai: 12 + 2 * 6, ren: 12 + 10 });
  });

  it('adds up over a run and goes into progress when it settles, capped at overheatAt; care chances refill', () => {
    let rs = startRun('ch1_hunt1', ['kai', 'ren'], pack, () => 0, T);
    rs = foughtBattle(addRunFatigue(rs, { kai: 30 }), { kai: 30, ren: 12 });
    expect(rs.fatigue).toEqual({ kai: 60, ren: 12 });
    expect(rs.fought).toBe(1); // addRunFatigue adds 히트 only; foughtBattle also counts the battle
    const before = { ...fresh(), fatigue: { kai: 50 }, careLeft: 0 };
    const after = finishRun({ ...rs, status: 'won' }, before, pack, T);
    expect(after.fatigue).toEqual({ kai: 100, ren: 12 });
    expect(after.careLeft).toBe(T.careMax);
    expect(newlyOverheated(before, after, T)).toEqual(['kai']);
    const lost = finishRun({ ...rs, status: 'lost' }, before, pack, T);
    expect(lost.fatigue.kai).toBe(100);
  });

  it('overheated means 히트 at overheatAt; the overheated cannot sortie', () => {
    const p = { ...fresh(), party: ['kai', 'ren'], fatigue: { kai: 100, ren: 99 } };
    expect(isOverheated(p, 'kai', T)).toBe(true);
    expect(isOverheated(p, 'ren', T)).toBe(false);
    expect(overheatedIds(p, pack, T)).toEqual(['kai']);
    expect(sortieParty(p, pack, T)).toEqual(['ren']);
    expect(addFatigue(p, { ren: -500 }, T).fatigue.ren).toBe(0);
  });
});

describe('care actions', () => {
  it('spend a chance and add affection; talk, meal and rest leave 히트 as it was', () => {
    const p = { ...fresh(), fatigue: { kai: 10 } };
    for (const id of ['talk', 'meal', 'rest']) {
      const action = CARE_ACTIONS.find(a => a.id === id)!;
      const r = applyCare(p, 'kai', id, T);
      if (!('progress' in r)) throw new Error('refused');
      expect(r.progress.careLeft).toBe(T.careMax - 1);
      expect(r.progress.affection.kai).toBe(action.affection);
      expect(r.progress.fatigue.kai, id).toBe(10);
    }
    expect(p.careLeft).toBe(T.careMax); // input untouched
  });

  it('can never lower 히트, even with an action whose data says so', () => {
    // Arrange: a local list (the shipped data untouched) whose talk says -30
    const actions = CARE_ACTIONS.map(a => (a.id === 'talk' ? { ...a, fatigue: -30 } : a));

    // Act
    const r = applyCare({ ...fresh(), fatigue: { kai: 50 } }, 'kai', 'talk', T, actions);

    // Assert
    if (!('progress' in r)) throw new Error('refused');
    expect(r.action.fatigue).toBe(-30);
    expect(r.progress.fatigue.kai).toBe(50);
    expect(CARE_ACTIONS.find(a => a.id === 'talk')!.fatigue).toBe(0);
  });

  it('a tiring action can bring on 과열', () => {
    const train = CARE_ACTIONS.find(a => a.fatigue > 0)!;
    const r = applyCare({ ...fresh(), fatigue: { kai: 100 - train.fatigue } }, 'kai', train.id, T);
    expect('progress' in r && isOverheated(r.progress, 'kai', T)).toBe(true);
  });

  it('are refused with no chance left, for an overheated character, or an unknown action', () => {
    expect(applyCare({ ...fresh(), careLeft: 0 }, 'kai', 'talk', T)).toEqual({ error: 'noChance' });
    expect(applyCare({ ...fresh(), fatigue: { kai: 100 } }, 'kai', 'talk', T)).toEqual({ error: 'overheated' });
    expect(applyCare(fresh(), 'kai', 'nope', T)).toEqual({ error: 'unknown' });
  });

  it('are closed while the chapter\'s care node for him is locked, with what it waits on', () => {
    const p = fresh();
    expect(careLock(pack, p, stats(p), 'kai')?.met).toBe(false);
    const done = { ...p, questsDone: ['q_ch1_hunt1'] };
    expect(careLock(pack, done, stats(done), 'kai')).toBeNull();
    expect(careLock(pack, p, stats(p), 'ren')).toBeNull(); // no care node: always open
  });
});

describe('heatLevel (one rule for every 히트 bar and state word)', () => {
  /** heatWarm 0.6 of overheatAt 100: 달아오름 from 60. */
  const W: Pick<Tuning, 'overheatAt' | 'heatWarm'> = { overheatAt: 100, heatWarm: 0.6 };
  const at = (n: number): Progress => ({ ...fresh(), fatigue: { kai: n } });

  it('is calm below heatWarm\'s share of overheatAt, warm from it, over at overheatAt', () => {
    // Act / Assert: the boundaries (exact numbers are the point)
    expect(heatLevel(fresh(), 'kai', W)).toBe('calm'); // no entry is 0
    expect(heatLevel(at(20), 'kai', W)).toBe('calm');
    expect(heatLevel(at(59), 'kai', W)).toBe('calm');
    expect(heatLevel(at(60), 'kai', W)).toBe('warm');
    expect(heatLevel(at(99), 'kai', W)).toBe('warm');
    expect(heatLevel(at(100), 'kai', W)).toBe('over');
  });

  it('follows the tuning: another heatWarm or overheatAt moves the lines', () => {
    // Act / Assert
    expect(heatLevel(at(20), 'kai', { overheatAt: 100, heatWarm: 0.2 })).toBe('warm');
    expect(heatLevel(at(50), 'kai', { overheatAt: 50, heatWarm: 0.6 })).toBe('over');
    expect(heatLevel(at(29), 'kai', { overheatAt: 50, heatWarm: 0.6 })).toBe('calm');
  });

  it('is over exactly when isOverheated, with the shipped tuning', () => {
    // Arrange
    const hot = defaultTuning.overheatAt;
    const warm = Math.ceil(hot * defaultTuning.heatWarm);

    // Act / Assert
    for (const n of [0, warm - 1, warm, hot - 1, hot]) {
      expect(heatLevel(at(n), 'kai', defaultTuning) === 'over', String(n)).toBe(isOverheated(at(n), 'kai', defaultTuning));
    }
    expect([heatLevel(at(warm - 1), 'kai', defaultTuning), heatLevel(at(warm), 'kai', defaultTuning)]).toEqual(['calm', 'warm']);
  });

  it('names each level and gives each its own theme colour: 안정 accent2, 달아오름 accent, 과열 danger', () => {
    // Act / Assert
    expect(HEAT_WORDS).toEqual({ calm: '안정', warm: '달아오름', over: '과열' });
    expect(HEAT_TONE).toEqual({ calm: 'accent2', warm: 'accent', over: 'danger' });
  });
});

describe('과열 진정', () => {
  it('releases 히트 to 0 and adds overheatAffection, spending no chance', () => {
    const p = { ...fresh(), fatigue: { kai: 100 }, careLeft: 0 };
    const q = calmOverheat(p, 'kai', T);
    expect(q.fatigue.kai).toBe(0);
    expect(q.affection.kai).toBe((p.affection.kai ?? 0) + T.overheatAffection);
    expect(q.careLeft).toBe(0);
  });

  it('plays his first unlocked adult scene not yet seen; once seen (or none unlocked) the scene is passed', () => {
    const locked = fresh();
    expect(bondScene(pack, locked, stats(locked), 'kai', NO_EVENTS_NOW)).toBeNull();
    const open = { ...fresh(), questsDone: ['q_ch1_hunt1'], affection: { ...fresh().affection, kai: 10 } };
    expect(bondScene(pack, open, stats(open), 'kai', NO_EVENTS_NOW)?.id).toBe('kai_adult_1');
    const seen = completeScene(open, pack.scenes.kai_adult_1);
    expect(bondScene(pack, seen, stats(seen), 'kai', NO_EVENTS_NOW)).toBeNull(); // stage 2 asks atk 25: passed
  });
});

describe('과열 진정 and the season\'s scenes', () => {
  /** The season fixture's period (winter: 2027-01-01 05:00 to 2027-01-15 05:00 KST) and the reward days after it. */
  const OPENS = eventTime('2027-01-01T05:00:00+09:00'), CLOSES = eventTime('2027-01-15T05:00:00+09:00');
  const DAY = 86_400_000, MID = OPENS + 3 * DAY, LONG_AFTER = CLOSES + 8 * DAY;

  /**
   * The test pack with the season over it, plus a season scene of kai's (an adult stand-in the
   * event lists, asking affection 5), and a player who saw the season's stories (민호 joined, his
   * season scene unlocked) and has kai at affection 10.
   */
  function seasonCare(): { season: ContentPack; p: Progress } {
    const season = mergePacks([loadTestPack(), loadSeasonPack()]);
    season.scenes.kai_winter = { id: 'kai_winter', kind: 'adult', char: 'kai', stage: 9, requires: [{ kind: 'affection', char: 'kai', gte: 5 }], script: 'minho_adult_1', onComplete: {} };
    season.events!.winter.nodes.push({ id: 'n5', type: 'scene', ref: 'kai_winter', requires: [] });
    const base = newProgress(season, T);
    const seen = ['winter_story_1', 'winter_story_2'].reduce((q, id) => completeScene(q, season.scenes[id]), base);
    return { season, p: { ...seen, roster: [...seen.roster, 'minho'], affection: { ...seen.affection, kai: 10 } } };
  }
  const seasonStats = (season: ContentPack, p: Progress) => (c: string) => effectiveStats(c, p, season);

  it('plays a season adult scene while its event is open', () => {
    // Arrange
    const { season, p } = seasonCare();

    // Act
    const minho = bondScene(season, p, seasonStats(season, p), 'minho', MID);
    const kai = bondScene(season, p, seasonStats(season, p), 'kai', MID);

    // Assert
    expect(minho?.id).toBe('minho_adult_1');
    expect(kai?.id).toBe('kai_winter');
  });

  it('passes a season adult scene once its event has closed, so it is not played outside the season', () => {
    // Arrange
    const { season, p } = seasonCare();

    // Act
    const scene = bondScene(season, p, seasonStats(season, p), 'minho', LONG_AFTER);

    // Assert
    expect(scene).toBeNull();
  });

  it('passes a season adult scene the pack ships before its event opens, and plays an unlocked regular one instead', () => {
    // Arrange: the season scene comes first by stage; kai's regular first scene is unlocked only in `q` (its hunt done).
    const { season, p } = seasonCare();
    season.scenes.kai_winter.stage = 0;
    const q = { ...p, questsDone: [...p.questsDone, 'q_ch1_hunt1'] };

    // Act
    const alone = bondScene(season, p, seasonStats(season, p), 'kai', OPENS - DAY);
    const withRegular = bondScene(season, q, seasonStats(season, q), 'kai', OPENS - DAY);

    // Assert
    expect(alone).toBeNull();
    expect(withRegular?.id).toBe('kai_adult_1');
  });
});

describe('line pools', () => {
  const line = (text: string): ScriptLine => ({ speaker: '카이', text, portrait: [{ char: 'kai', pos: 'center' }] });
  const withPools = (scripts: Record<string, ScriptLine[]>): ContentPack => ({ ...loadTestPack(), scripts: { ...pack.scripts, ...scripts } });
  const p = withPools({
    greet_kai: [line('안녕'), line('왔어?')],
    heat_kai: [line('…덥네')],
    greet_ren: [line('어서 와')],
    care_talk_kai: [{ text: '', choice: [{ text: 'x', goto: 0 }] }, line('고마워')],
  });

  it('a pool is its lines with text and no choices; a missing pool is empty', () => {
    expect(linePool(p, 'care_talk_kai').map(l => l.text)).toEqual(['고마워']);
    expect(linePool(p, 'nope')).toEqual([]);
    expect(pickLine(p, 'nope', () => 0)).toBeNull();
  });

  it('a line that still holds the frame mark ✎ is never drawn (in its text, speaker or caption)', () => {
    // Arrange: a pool written half way, as a frame on R2 is while the user fills it.
    const half = withPools({
      care_meal_kai: [line('✎1 밥 먹으며 웃는다.'), line('맛있네.'), { text: '…', direction: '✎ 숟가락을 내려놓는다' }, { speaker: '✎', text: '응.' }],
      care_rest_kai: [line('✎2 졸린 듯 하품한다.')],
    });

    // Act / Assert: only the written line is left, a pool of slots alone is empty.
    expect(linePool(half, 'care_meal_kai').map(l => l.text)).toEqual(['맛있네.']);
    for (const v of [0, 0.5, 0.99]) expect(pickLine(half, 'care_meal_kai', seq(v))?.text).toBe('맛있네.');
    expect(linePool(half, 'care_rest_kai')).toEqual([]);
    expect(pickLine(half, 'care_rest_kai', seq(0))).toBeNull();
  });

  it('a character whose greeting pool holds only ✎ slots does not greet', () => {
    const slots = withPools({ greet_kai: [line('✎1 손을 든다.')], greet_ren: [line('어서 와')] });
    const prog = { ...fresh(), roster: ['kai', 'ren'] };
    expect(pickGreeter(slots, prog, seq(0))).toBe('ren');
    expect(wordOf(slots, prog, 'kai', T, seq(0))).toBeNull();
  });

  it('picks one line with the rng', () => {
    expect(pickLine(p, poolId.greet('kai'), seq(0.99))?.text).toBe('왔어?');
    expect(pickLine(p, poolId.greet('kai'), seq(0))?.text).toBe('안녕');
  });

  it('the greeter is a roster character with a greeting pool', () => {
    const prog = { ...fresh(), roster: ['kai', 'ren', 'doyun'] };
    expect(pickGreeter(p, prog, seq(0))).toBe('kai');
    expect(pickGreeter(p, prog, seq(0.99))).toBe('ren'); // doyun has no pool
    expect(pickGreeter(p, { ...prog, roster: ['doyun'] }, seq(0))).toBeNull();
  });

  it('an overheated character speaks from his heat pool', () => {
    expect(wordOf(p, { ...fresh(), fatigue: { kai: 100 } }, 'kai', T, seq(0))?.text).toBe('…덥네');
    expect(wordOf(p, fresh(), 'kai', T, seq(0))?.text).toBe('안녕');
    expect(wordOf(p, { ...fresh(), fatigue: { ren: 100 } }, 'ren', T, seq(0))?.text).toBe('어서 와'); // no heat pool: greeting
  });
});

describe('settings', () => {
  it('reads stored settings, filling anything missing or broken from the defaults', () => {
    expect(parseSettings(null)).toStrictEqual({ textSpeed: 'normal', autoSpeed: 'normal', block: 'tap', lockedPreview: 'on', textSize: 'normal', shake: 'on', cgView: 'off', cover: 'off', sound: 'normal' });
    expect(parseSettings('{"textSpeed":"fast","block":"auto"}')).toStrictEqual({ textSpeed: 'fast', autoSpeed: 'normal', block: 'auto', lockedPreview: 'on', textSize: 'normal', shake: 'on', cgView: 'off', cover: 'off', sound: 'normal' });
    expect(parseSettings('{"textSpeed":"warp","autoSpeed":"slow","block":7}')).toStrictEqual({ textSpeed: 'normal', autoSpeed: 'slow', block: 'tap', lockedPreview: 'on', textSize: 'normal', shake: 'on', cgView: 'off', cover: 'off', sound: 'normal' });
    expect(parseSettings('not json')).toStrictEqual({ textSpeed: 'normal', autoSpeed: 'normal', block: 'tap', lockedPreview: 'on', textSize: 'normal', shake: 'on', cgView: 'off', cover: 'off', sound: 'normal' });
  });

  it('reads the locked-preview switch and the lobby pick; a broken one is left at its default (통합 할 일 5)', () => {
    expect(parseSettings('{"lockedPreview":"off","lobbyRep":"ijun"}')).toStrictEqual({ textSpeed: 'normal', autoSpeed: 'normal', block: 'tap', lockedPreview: 'off', textSize: 'normal', shake: 'on', cgView: 'off', cover: 'off', sound: 'normal', lobbyRep: 'ijun' });
    expect(parseSettings('{"lockedPreview":true,"lobbyRep":"Ijun!"}')).toStrictEqual({ textSpeed: 'normal', autoSpeed: 'normal', block: 'tap', lockedPreview: 'on', textSize: 'normal', shake: 'on', cgView: 'off', cover: 'off', sound: 'normal' });
    expect(parseSettings('{"lobbyRep":7}')).not.toHaveProperty('lobbyRep');
    // The settings an older build stored (three keys) read with the new ones at their defaults.
    expect(parseSettings('{"textSpeed":"slow","autoSpeed":"fast","block":"easy"}')).toStrictEqual({ textSpeed: 'slow', autoSpeed: 'fast', block: 'easy', lockedPreview: 'on', textSize: 'normal', shake: 'on', cgView: 'off', cover: 'off', sound: 'normal' });
  });

  it('reads the sound volume; a missing or broken one is 보통 (통합 할 일 13)', () => {
    // Arrange
    const kept = ['off', 'low', 'normal'].map((v) => parseSettings(`{"sound":"${v}"}`).sound);

    // Act
    const broken = [parseSettings('{"sound":"loud"}'), parseSettings('{"sound":0}'), parseSettings('{"textSpeed":"fast"}'), parseSettings(null)];

    // Assert
    expect(kept).toEqual(['off', 'low', 'normal']);
    for (const s of broken) expect(s.sound).toBe('normal');
    expect(SOUNDS.map((s) => [s.id, s.label])).toEqual([['off', '끄기'], ['low', '작게'], ['normal', '보통']]);
  });

  it('reads the dialogue type size and the shake switch; a broken one is left at its default (통합 할 일 10)', () => {
    expect(parseSettings('{"textSize":"large","shake":"off"}')).toMatchObject({ textSize: 'large', shake: 'off' });
    expect(parseSettings('{"textSize":"huge","shake":false}')).toMatchObject({ textSize: 'normal', shake: 'on', cgView: 'off', cover: 'off', sound: 'normal' });
  });

  it('reads the CG 감상 switch, off by default; a broken one is left off (통합 할 일 9)', () => {
    expect(parseSettings(null).cgView).toBe('off');
    expect(parseSettings('{"cgView":"on"}').cgView).toBe('on');
    expect(parseSettings('{"cgView":true}').cgView).toBe('off');
  });

  it('reads the 공공장소 가리기 switch, off by default, and the backdrop pick; a broken one is left out (통합 할 일 9 §4)', () => {
    expect(parseSettings(null).cover).toBe('off');
    expect(parseSettings('{"cover":"on","stageCg":"cg_taeho_gym_01"}')).toMatchObject({ cover: 'on', stageCg: 'cg_taeho_gym_01' });
    expect(parseSettings('{"cover":1}').cover).toBe('off');
    for (const bad of ['7', '""', '"cg taeho"', '"../cg_x"', `"${'c'.repeat(129)}"`]) {
      expect(parseSettings(`{"stageCg":${bad}}`)).not.toHaveProperty('stageCg');
    }
  });

  it('CG 감상 on reaches the tuning, off it is as before (통합 할 일 9)', () => {
    // Arrange
    const plain = { textSpeed: 'normal', autoSpeed: 'normal', block: 'tap', lockedPreview: 'on', textSize: 'normal', shake: 'on', cgView: 'off', cover: 'off' } as const;

    // Act
    const on = applySettings(T, { ...plain, cgView: 'on' });

    // Assert
    expect(T.cgView).toBe(false);
    expect(applySettings(T, plain).cgView).toBe(false);
    expect(on).toEqual({ ...T, cgView: true });
  });

  it('large type and shake off reach the tuning; the defaults change nothing (통합 할 일 10)', () => {
    // Arrange
    const plain = { textSpeed: 'normal', autoSpeed: 'normal', block: 'tap', lockedPreview: 'on', textSize: 'normal', shake: 'on', cgView: 'off', cover: 'off' } as const;

    // Act
    const large = applySettings(T, { ...plain, textSize: 'large' });
    const still = applySettings(T, { ...plain, shake: 'off' });

    // Assert
    expect(applySettings(T, plain)).toEqual(T);
    expect(T.largeDialogue).toBe(false);
    expect(large.largeDialogue).toBe(true);
    expect(large.battle).toEqual(T.battle);
    expect(still.battle).toEqual({ ...T.battle, shakePx: 0, shakeCritPx: 0, cutinShakePx: 0 });
    expect(still.largeDialogue).toBe(false);
  });

  it('shake off stills the story\'s [화면: 흔들림] too, but not its [화면: 번쩍] (통합 할 일 13)', () => {
    // Arrange
    const plain = { textSpeed: 'normal', autoSpeed: 'normal', block: 'tap', lockedPreview: 'on', textSize: 'normal', shake: 'on', cgView: 'off', cover: 'off', sound: 'normal' } as const;

    // Act
    const still = applySettings(T, { ...plain, shake: 'off' });

    // Assert
    expect(T.storyShakeMs).toBeGreaterThan(0);
    expect(T.storyShakeIntensity).toBeGreaterThan(0);
    expect(still.storyShakeIntensity).toBe(0);
    expect([still.storyShakeMs, still.storyFlashMs]).toEqual([T.storyShakeMs, T.storyFlashMs]);
    expect(T.storyFlashMs).toBeGreaterThan(0);
  });

  it('scales text speed and the auto waits; normal changes nothing', () => {
    expect(applySettings(T, { textSpeed: 'normal', autoSpeed: 'normal', block: 'tap', lockedPreview: 'on', textSize: 'normal', shake: 'on', cgView: 'off', cover: 'off' })).toEqual(T);
    const fast = applySettings(T, { textSpeed: 'fast', autoSpeed: 'fast', block: 'tap', lockedPreview: 'on', textSize: 'normal', shake: 'on', cgView: 'off', cover: 'off', sound: 'normal' });
    expect(fast.textSpeed).toBeGreaterThan(T.textSpeed);
    expect(fast.autoWaitBaseMs).toBeLessThan(T.autoWaitBaseMs);
    const slow = applySettings(T, { textSpeed: 'slow', autoSpeed: 'slow', block: 'tap', lockedPreview: 'on', textSize: 'normal', shake: 'on', cgView: 'off', cover: 'off', sound: 'normal' });
    expect(slow.textSpeed).toBeLessThan(T.textSpeed);
    expect(slow.autoWaitPerCharMs).toBeGreaterThan(T.autoWaitPerCharMs);
  });

  it('gives 막기 more room with 넉넉하게, and leaves it alone otherwise', () => {
    const easy = applySettings(T, { textSpeed: 'normal', autoSpeed: 'normal', block: 'easy', lockedPreview: 'on' });
    expect(easy.blockGoodMs).toBeGreaterThan(T.blockGoodMs);
    expect(easy.blockPerfectMs).toBeGreaterThan(T.blockPerfectMs);
    expect(easy.blockWindupMs).toBe(T.blockWindupMs);
    expect(applySettings(T, { textSpeed: 'normal', autoSpeed: 'normal', block: 'auto', lockedPreview: 'on' })).toEqual(T);
  });
});
