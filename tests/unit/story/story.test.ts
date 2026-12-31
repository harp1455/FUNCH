import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scriptSources } from '../../../src/core/baseScripts';
import { parseScriptsMd, scriptIdOf } from '../../../src/core/scriptMd';
import { bondReward } from '../../../src/core/bondView';
import { castOf, loadBasePack, mdScripts, validatePack } from '../../../src/core/content';
import { loadTestPack } from '../fixtures/pack';
import { newProgress, type Progress } from '../../../src/core/progress';
import {
  advance, applyStory, atEnd, backlog, current, finishStory, firstViewHeat, lineScreen, lineSfx, musicAt, releasedBy, sceneHeat, scriptSfx, stageAt,
  startStory, type StoryCursor,
} from '../../../src/core/story';
import { defaultTuning, type Tuning } from '../../../src/core/tuning';
import type { ContentPack, EpisodeType, SceneDef, ScriptLine } from '../../../src/core/types';

/** The rules' tuning, with the 과열 mark pinned. */
const T: Tuning = { ...defaultTuning, overheatAt: 100 };

/** Base pack clone with an extra synthetic script `t`. */
function packWithScript(script: ScriptLine[]): ContentPack {
  const p = structuredClone(loadTestPack());
  p.scripts.t = script;
  return p;
}

/** Lines: 0 plain, 1 choice (-> 3 with flag+affection / -> 2), 2 plain, 3 plain, 4 plain end, 5 unreachable. */
const BRANCHY: ScriptLine[] = [
  { text: 'a' },
  {
    text: 'b',
    choice: [
      { text: 'jump', goto: 3, set: ['f1', 'f1'], affection: { char: 'kai', delta: 2 } },
      { text: 'stay', goto: 2 },
    ],
  },
  { text: 'c' },
  { text: 'd' },
  { text: 'e', end: true },
  { text: 'f' },
];

function step(cur: StoryCursor | 'done', pack: ContentPack, choice?: number): StoryCursor {
  if (cur === 'done') throw new Error('already done');
  const next = advance(cur, pack, choice);
  if (next === 'done') throw new Error('unexpected done');
  return next;
}

describe('story runner', () => {
  const pack = packWithScript(BRANCHY);

  it('starts at line 0 with empty state; unknown script throws', () => {
    const cur = startStory('t', pack);
    expect(cur).toEqual({ scriptId: 't', i: 0, flagsSet: [], affectionDelta: {}, history: [] });
    expect(current(cur, pack).text).toBe('a');
    expect(() => startStory('nope', pack)).toThrow();
  });

  it('plain advance goes to i+1 without mutating the old cursor', () => {
    const cur = startStory('t', pack);
    const next = step(cur, pack);
    expect(next.i).toBe(1);
    expect(next.history).toEqual([0]);
    expect(cur.i).toBe(0);
    expect(cur.history).toEqual([]);
  });

  it('a choice line throws without a choiceIndex or with one out of range', () => {
    const cur = advance(startStory('t', pack), pack) as StoryCursor;
    expect(() => advance(cur, pack)).toThrow();
    expect(() => advance(cur, pack, 2)).toThrow();
    expect(() => advance(cur, pack, -1)).toThrow();
  });

  it('choosing applies goto, flags (deduped) and affection', () => {
    const at1 = advance(startStory('t', pack), pack) as StoryCursor;
    const next = advance(at1, pack, 0) as StoryCursor;
    expect(next.i).toBe(3);
    expect(next.flagsSet).toEqual(['f1']);
    expect(next.affectionDelta).toEqual({ kai: 2 });
    expect(next.history).toEqual([0, 1]);
    expect(at1.flagsSet).toEqual([]);
  });

  it('an end line and the last line both finish', () => {
    const at4 = { ...startStory('t', pack), i: 4 };
    expect(advance(at4, pack)).toBe('done');
    const last = packWithScript([{ text: 'x' }, { text: 'y' }]);
    expect(advance({ ...startStory('t', last), i: 1 }, last)).toBe('done');
  });

  it('rejects a choice goto that is out of bounds', () => {
    const bad = packWithScript([{ text: 'x', choice: [{ text: 'go', goto: 9 }] }]);
    expect(() => advance(startStory('t', bad), bad, 0)).toThrow();
  });

  it('backlog returns the last n lines in read order across a goto jump', () => {
    let cur = startStory('t', pack);
    cur = step(cur, pack); // at 1
    cur = step(cur, pack, 0); // jump to 3
    expect(backlog(cur, pack, 2).map((l) => l.text)).toEqual(['b', 'd']);
    expect(backlog(cur, pack, 10).map((l) => l.text)).toEqual(['a', 'b', 'd']);
    expect(backlog(cur, pack, 0)).toEqual([]);
    expect(backlog(cur, pack, -3)).toEqual([]);
  });

  it('works with the fixture pack ch1_intro script', () => {
    const base = loadTestPack();
    let cur = startStory('ch1_intro', base);
    cur = step(cur, base);
    cur = step(cur, base);
    const next = step(cur, base, 0);
    expect(next.affectionDelta).toEqual({ kai: 1 });
  });
});

describe('applyStory', () => {
  it('merges flags and affection into a new Progress without mutating inputs', () => {
    const base = loadTestPack();
    const p = { ...newProgress(base), flags: ['old', 'f1'] };
    p.affection = { kai: 3 };
    const cur: StoryCursor = { scriptId: 't', i: 0, flagsSet: ['f1', 'f2'], affectionDelta: { kai: 2, mia: 1 }, history: [] };
    const snapshot = structuredClone(p);
    const out = applyStory(p, cur);
    expect(out.flags).toEqual(['old', 'f1', 'f2']);
    expect(out.affection).toEqual({ kai: 5, mia: 1 });
    expect(out.seenScenes).toEqual(p.seenScenes);
    expect(p).toEqual(snapshot);
  });
});

/** Walks a cursor through `picks`: a number picks that choice, null moves on. */
function walk(pack: ContentPack, id: string, picks: (number | null)[]): StoryCursor {
  let cur = startStory(id, pack);
  for (const p of picks) cur = step(cur, pack, p ?? undefined);
  return cur;
}

describe('stageAt', () => {
  it('keeps the speaker when a fourth portrait follows three simultaneous entrances', () => {
    const pack = loadBasePack();
    pack.scripts.testCast = [
      { speaker: '태호', text: '1', portrait: ['taeho', 'ijun', 'mujin'].map(char => ({ char, pos: 'center' })) },
      { text: '2', portrait: [{ char: 'doyun', pos: 'center' }] },
    ];
    expect(stageAt(walk(pack, 'testCast', [null]), pack).portraits.map(p => p.char)).toEqual(['taeho', 'mujin', 'doyun']);
  });

  // 0 bg a / 1 portrait / 2 cg x / 3 plain / 4 cg "" / 5 bg b + cg y / 6 bg c / 7 choice -> 8 or 9 / 8 cg z, end / 9 plain end
  const STAGED: ScriptLine[] = [
    { text: '0', bg: 'bg_a' },
    { speaker: '카이', text: '1', portrait: [{ char: 'kai', pose: 'default_smile', pos: 'left' }, { char: 'ren', pos: 'right' }] },
    { text: '2', cg: 'cg_x' },
    { text: '3' },
    { text: '4', cg: '' },
    { text: '5', bg: 'bg_b', cg: 'cg_y' },
    { text: '6', bg: 'bg_c' },
    { text: '7', choice: [{ text: 'z', goto: 8 }, { text: 'plain', goto: 9 }] },
    { text: '8', cg: 'cg_z', end: true },
    { text: '9', end: true },
  ];
  const pack = packWithScript(STAGED);

  it('starts with the first line\'s background and no CG or portraits', () => {
    expect(stageAt(startStory('t', pack), pack)).toEqual({ bg: 'bg_a', cg: null, portraits: [] });
  });

  it('keeps the background until a line changes it, and keeps the cast on stage until the place changes', () => {
    const at1 = walk(pack, 't', [null]);
    expect(stageAt(at1, pack)).toEqual({
      bg: 'bg_a', cg: null, portraits: [{ char: 'kai', pose: 'default_smile', pos: 'left' }, { char: 'ren', pos: 'right' }],
    });
    expect(stageAt(walk(pack, 't', [null, null]), pack)).toMatchObject({ bg: 'bg_a', cg: 'cg_x', portraits: [{ char: 'kai' }, { char: 'ren' }] });
    expect(stageAt(walk(pack, 't', [null, null, null, null, null]), pack).portraits).toEqual([]); // bg_b: a new place, an empty stage
  });

  it('keeps a CG up until "cg": "" closes it', () => {
    expect(stageAt(walk(pack, 't', [null, null, null]), pack).cg).toBe('cg_x');
    expect(stageAt(walk(pack, 't', [null, null, null, null]), pack)).toMatchObject({ bg: 'bg_a', cg: null });
  });

  it('a line with a new background closes the CG unless it brings its own', () => {
    expect(stageAt(walk(pack, 't', [null, null, null, null, null]), pack)).toMatchObject({ bg: 'bg_b', cg: 'cg_y' });
    expect(stageAt(walk(pack, 't', [null, null, null, null, null, null]), pack)).toMatchObject({ bg: 'bg_c', cg: null });
  });

  it('follows the lines actually read: a branch not taken never counts', () => {
    const before = walk(pack, 't', [null, null, null, null, null, null, null]); // at 7
    expect(stageAt(step(before, pack, 0), pack)).toMatchObject({ bg: 'bg_c', cg: 'cg_z' });
    expect(stageAt(step(before, pack, 1), pack)).toMatchObject({ bg: 'bg_c', cg: null });
  });

  it('"bg": "" clears the background', () => {
    const p = packWithScript([{ text: 'a', bg: 'bg_a' }, { text: 'b', bg: '' }]);
    expect(stageAt(walk(p, 't', [null]), p).bg).toBeNull();
  });
});

describe('stageAt: the cast (spec 2026-12-21-lobby-care-overheat §6)', () => {
  const said = (char: string, text: string, extra: Partial<ScriptLine> = {}): ScriptLine => ({ speaker: char, text, portrait: [{ char, pos: 'center' }], ...extra });
  const cast = (p: ContentPack, picks: number): { char: string; pos: string }[] =>
    stageAt(walk(p, 't', Array(picks).fill(null)), p).portraits.map(({ char, pos }) => ({ char, pos }));

  it('[등장: 카이, 렌] then 카이 speaking: 카이 left, 렌 right, as the md names them (review M-11)', () => {
    const md = '# 시험\n\n- 스크립트 ID: `t`\n\n---\n\n[등장: 카이, 렌]\n\n**카이:** 안녕.\n\n[장면 끝]\n';
    const [parsed] = parseScriptsMd(md, { file: 't.md', cast: { 카이: 'kai', 렌: 'ren' } });
    expect(cast(packWithScript(parsed.lines), 0)).toEqual([{ char: 'kai', pos: 'left' }, { char: 'ren', pos: 'right' }]);
  });

  it('one speaker stands in the centre; a second makes them left and right in order of coming on', () => {
    const p = packWithScript([said('kai', 'a'), { text: 'narration' }, said('ren', 'b'), said('kai', 'c')]);
    expect(cast(p, 0)).toEqual([{ char: 'kai', pos: 'center' }]);
    expect(cast(p, 1)).toEqual([{ char: 'kai', pos: 'center' }]); // narration keeps the stage
    expect(cast(p, 2)).toEqual([{ char: 'kai', pos: 'left' }, { char: 'ren', pos: 'right' }]);
    expect(cast(p, 3)).toEqual([{ char: 'kai', pos: 'left' }, { char: 'ren', pos: 'right' }]); // speaking again moves nobody
  });

  it('three stand across; a fourth pushes out the one mentioned longest ago', () => {
    const p = packWithScript([said('a', '1'), said('b', '2'), said('c', '3'), said('a', '4'), said('d', '5')]);
    expect(cast(p, 2)).toEqual([{ char: 'a', pos: 'left' }, { char: 'b', pos: 'center' }, { char: 'c', pos: 'right' }]);
    expect(cast(p, 4)).toEqual([{ char: 'a', pos: 'left' }, { char: 'c', pos: 'center' }, { char: 'd', pos: 'right' }]);
  });

  it('a look stays while he stands on stage, until another is given or he comes on anew', () => {
    const look = (p: ContentPack, picks: number) => stageAt(walk(p, 't', Array(picks).fill(null)), p).portraits.find(c => c.char === 'a')?.pose;
    const p = packWithScript([
      said('a', '1'), said('a', '2', { portrait: [{ char: 'a', pose: 'beast_neutral', pos: 'center' }] }), said('b', '3'), said('a', '4'),
      said('a', '5', { portrait: [{ char: 'a', pose: 'default_neutral', pos: 'center' }] }),
      said('a', '6', { portrait: [{ char: 'a', pose: 'beast_neutral', pos: 'center' }] }), said('a', '7', { bg: 'bg_b' }),
    ]);
    expect([0, 1, 2, 3, 4, 5, 6].map(i => look(p, i))).toEqual([
      undefined, 'beast_neutral', 'beast_neutral', 'beast_neutral', 'default_neutral', 'beast_neutral', undefined,
    ]);
  });

  it('exit takes one off (the rest close up) and "*" clears the stage', () => {
    const p = packWithScript([said('a', '1'), said('b', '2'), { text: '3', exit: ['a'] }, said('a', '4'), { text: '5', exit: ['*'] }]);
    expect(cast(p, 2)).toEqual([{ char: 'b', pos: 'center' }]);
    expect(cast(p, 3)).toEqual([{ char: 'b', pos: 'left' }, { char: 'a', pos: 'right' }]);
    expect(cast(p, 4)).toEqual([]);
  });

  it('follows the path read: a branch\'s speaker is on stage only on that branch', () => {
    const p = packWithScript([
      said('a', 'q', { choice: [{ text: 'x', goto: 1 }, { text: 'y', goto: 2 }] }),
      said('b', 'x', { goto: 3 }),
      { text: 'y' },
      { text: 'join', end: true },
    ]);
    expect(cast(p, 0).length).toBe(1);
    expect(stageAt(walk(p, 't', [0, null]), p).portraits.map(c => c.char)).toEqual(['a', 'b']);
    expect(stageAt(walk(p, 't', [1, null]), p).portraits.map(c => c.char)).toEqual(['a']);
  });
});

describe('atEnd', () => {
  it('is true on an end line and on the last line, false elsewhere and on a choice line', () => {
    const pack = packWithScript(BRANCHY);
    expect(atEnd(startStory('t', pack), pack)).toBe(false);
    expect(atEnd({ ...startStory('t', pack), i: 1 }, pack)).toBe(false); // choices
    expect(atEnd({ ...startStory('t', pack), i: 4 }, pack)).toBe(true); // end
    const last = packWithScript([{ text: 'x' }, { text: 'y' }]);
    expect(atEnd({ ...startStory('t', last), i: 1 }, last)).toBe(true);
    const lastChoice = packWithScript([{ text: 'x', choice: [{ text: 'again', goto: 0 }] }]);
    expect(atEnd(startStory('t', lastChoice), lastChoice)).toBe(false);
  });
});

describe('the story\'s sound and screen cues (통합 할 일 13, spec 2026-12-30-sound-design rules 10-11)', () => {
  // 0 music a / 1 sfx / 2 choice -> 3 (music off) or 4 / 3 end / 4 music b, end
  const SOUNDED: ScriptLine[] = [
    { text: '0', music: 'bgm_a' },
    { text: '1', sfx: ['sfx_door'], screen: ['shake'] },
    { text: '2', choice: [{ text: 'quiet', goto: 3 }, { text: 'loud', goto: 4 }] },
    { text: '3', music: '', end: true },
    { text: '4', music: 'bgm_b', sfx: ['sfx_door', 'sfx_bell'], end: true },
  ];
  const pack = packWithScript(SOUNDED);

  it('the music is the last one along the lines read, and holds until another', () => {
    expect(musicAt(startStory('t', pack), pack)).toBe('bgm_a');
    expect(musicAt(walk(pack, 't', [null, null]), pack)).toBe('bgm_a');
  });

  it('a branch not taken never counts, and [음악: 끄기] is no music', () => {
    expect(musicAt(walk(pack, 't', [null, null, 0]), pack)).toBe('');
    expect(musicAt(walk(pack, 't', [null, null, 1]), pack)).toBe('bgm_b');
    // 0 music a / 1 choice -> 2 (music off, then on to 4) or 3 / 3 plain -> 4 / 4 end: by 3, line 2 was never read
    const forked = packWithScript([
      { text: '0', music: 'bgm_a' },
      { text: '1', choice: [{ text: 'quiet', goto: 2 }, { text: 'on', goto: 3 }] },
      { text: '2', music: '', goto: 4 },
      { text: '3', goto: 4 },
      { text: '4', end: true },
    ]);
    expect(musicAt(walk(forked, 't', [null, 1]), forked)).toBe('bgm_a');
    expect(musicAt(walk(forked, 't', [null, 1, null]), forked)).toBe('bgm_a');
    expect(musicAt(walk(forked, 't', [null, 0, null]), forked)).toBe('');
  });

  it('a script with no music names none, so the story plays the table\'s own', () => {
    const quiet = packWithScript([{ text: 'a' }, { text: 'b' }]);
    expect(musicAt(walk(quiet, 't', [null]), quiet)).toBeUndefined();
  });

  it('a line\'s effects and screen effects, and every effect of a script once each', () => {
    expect(lineSfx(SOUNDED[4])).toEqual(['sfx_door', 'sfx_bell']);
    expect(lineScreen(SOUNDED[1])).toEqual(['shake']);
    expect([lineSfx(SOUNDED[0]), lineScreen(SOUNDED[0])]).toEqual([[], []]);
    expect(scriptSfx(SOUNDED)).toEqual(['sfx_door', 'sfx_bell']);
    expect(scriptSfx(undefined)).toEqual([]);
  });

  it('a pack\'s bad cue fields are passed over, and do not cost the pack', () => {
    const bad = [
      { text: '0', music: 'bgm_a' },
      { text: '1', music: 7, sfx: 'sfx_door', screen: 'shake' },
      { text: '2', music: 'Not A Name', sfx: ['sfx_ok', 3, 'Bad Name', null], screen: ['shake', 'spin', 1] },
      { text: '3', end: true },
    ] as unknown as ScriptLine[];
    const p = packWithScript(bad);
    expect(validatePack(p)).toEqual([]);
    expect(musicAt(walk(p, 't', [null, null, null]), p)).toBe('bgm_a');
    expect([lineSfx(bad[1]), lineScreen(bad[1])]).toEqual([[], []]);
    expect([lineSfx(bad[2]), lineScreen(bad[2])]).toEqual([['sfx_ok'], ['shake']]);
    expect(scriptSfx(bad)).toEqual(['sfx_ok']);
  });
});

describe('finishStory', () => {
  const base = loadTestPack();

  it('the first time applies the choices, then the scene\'s onComplete, and marks it seen', () => {
    const p = { ...newProgress(base), seenScenes: ['ch1_intro'], questsDone: ['q_ch1_hunt1'] };
    p.affection = { ...p.affection, kai: 10 };
    const cur: StoryCursor = { ...startStory('kai_adult_1', base), flagsSet: ['f_pick'], affectionDelta: { kai: 2 } };
    const out = finishStory(p, cur, base.scenes.kai_adult_1);
    expect(out.seenScenes).toEqual(['ch1_intro', 'kai_adult_1']);
    expect(out.sceneBonuses).toEqual({ kai: { atk: 3 } });
    expect(out.flags).toEqual(['f_pick']);
    expect(out.affection.kai).toBe(12);
    expect(p.seenScenes).toEqual(['ch1_intro']); // input untouched
  });

  it('a replay changes nothing: no second bonus, no second choice effects, no release of 히트', () => {
    const p = { ...newProgress(base), seenScenes: ['kai_adult_1'], sceneBonuses: { kai: { atk: 3 } }, fatigue: { kai: 100 } };
    const cur: StoryCursor = { ...startStory('kai_adult_1', base), flagsSet: ['f_pick'], affectionDelta: { kai: 2 } };
    const out = finishStory(p, cur, base.scenes.kai_adult_1, T);
    expect(out).toBe(p);
    expect(out.sceneBonuses).toEqual({ kai: { atk: 3 } });
    expect(out.fatigue.kai).toBe(100);
  });
});

describe('finishStory and 히트 (Progress.fatigue)', () => {
  const base = loadTestPack();
  /** The test pack with extra scenes over it, each with a one-line script of its own id. */
  const withScenes = (...defs: SceneDef[]): ContentPack => ({
    ...base,
    scenes: { ...base.scenes, ...Object.fromEntries(defs.map(d => [d.id, d])) },
    scripts: { ...base.scripts, ...Object.fromEntries(defs.map(d => [d.script, [{ text: d.id, end: true }]])) },
  });
  const episode = (id: string, type: EpisodeType, char?: string): SceneDef => ({
    id, kind: 'episode', ...(char ? { char } : {}), requires: [], script: id, onComplete: {}, episode: { type, place: 'gym' },
  });
  const play = (pk: ContentPack, p: Progress, id: string): Progress => finishStory(p, startStory(pk.scenes[id].script, pk), pk.scenes[id], T);

  it('the first full view of a 결속 장면 releases his 히트 to 0', () => {
    const p = { ...newProgress(base), questsDone: ['q_ch1_hunt1'], fatigue: { kai: 80, ren: 40 } };
    const out = play(base, p, 'kai_adult_1');
    expect(out.fatigue).toEqual({ kai: 0, ren: 40 });
    expect(p.fatigue.kai).toBe(80); // input untouched
    // and a second play is a replay: nothing moves
    const again = play(base, { ...out, fatigue: { kai: 60 } }, 'kai_adult_1');
    expect(again.fatigue.kai).toBe(60);
  });

  it('a first view at 0 히트 writes no new entry', () => {
    const out = play(base, newProgress(base), 'kai_adult_1');
    expect(out.fatigue).toEqual({});
  });

  it('the first full view of an attack episode releases its companion\'s 히트; place and story episodes leave it', () => {
    const pk = withScenes(episode('ep_attack', 'attack', 'kai'), episode('ep_place', 'place', 'kai'), episode('ep_story', 'story', 'kai'), episode('ep_cast', 'place'));
    const p = { ...newProgress(pk), fatigue: { kai: 70 } };
    expect(play(pk, p, 'ep_attack').fatigue.kai).toBe(0);
    expect(play(pk, p, 'ep_place').fatigue.kai).toBe(70);
    expect(play(pk, p, 'ep_story').fatigue.kai).toBe(70);
    expect(play(pk, p, 'ep_cast').fatigue.kai).toBe(70);
    // a story scene of his releases nothing either
    expect(play(pk, p, 'ch1_intro').fatigue.kai).toBe(70);
  });

  it('onComplete.heat adds to that character\'s 히트 once, kept within 0..overheatAt', () => {
    const up: SceneDef = { id: 'heat_up', kind: 'story', char: 'ren', requires: [], script: 'heat_up', onComplete: { heat: { char: 'kai', delta: 30 } } };
    const down: SceneDef = { id: 'heat_down', kind: 'story', requires: [], script: 'heat_down', onComplete: { heat: { char: 'kai', delta: -50 } } };
    const pk = withScenes(up, down);
    expect(play(pk, { ...newProgress(pk), fatigue: { kai: 20 } }, 'heat_up').fatigue.kai).toBe(50);
    expect(play(pk, { ...newProgress(pk), fatigue: { kai: 90 } }, 'heat_up').fatigue.kai).toBe(T.overheatAt);
    expect(play(pk, newProgress(pk), 'heat_up').fatigue.kai).toBe(30);
    expect(play(pk, { ...newProgress(pk), fatigue: { kai: 20 } }, 'heat_down').fatigue.kai).toBe(0);
    // once: a replay adds nothing
    const once = play(pk, { ...newProgress(pk), fatigue: { kai: 20 } }, 'heat_up');
    expect(play(pk, once, 'heat_up').fatigue.kai).toBe(50);
  });

  it('the cap is the tuning\'s overheatAt', () => {
    const up: SceneDef = { id: 'heat_up', kind: 'story', requires: [], script: 'heat_up', onComplete: { heat: { char: 'kai', delta: 500 } } };
    const pk = withScenes(up);
    const out = finishStory(newProgress(pk), startStory('heat_up', pk), up, { ...T, overheatAt: 60 });
    expect(out.fatigue.kai).toBe(60);
  });

  it('the release comes before onComplete.heat', () => {
    const scene: SceneDef = { ...base.scenes.kai_adult_1, id: 'kai_adult_x', script: 'kai_adult_x', onComplete: { heat: { char: 'kai', delta: -10 } } };
    const other: SceneDef = { ...base.scenes.kai_adult_1, id: 'kai_adult_y', script: 'kai_adult_y', onComplete: { heat: { char: 'ren', delta: 25 } } };
    const pk = withScenes(scene, other);
    expect(play(pk, { ...newProgress(pk), fatigue: { kai: 80 } }, 'kai_adult_x').fatigue.kai).toBe(0);
    expect(play(pk, { ...newProgress(pk), fatigue: { kai: 80, ren: 10 } }, 'kai_adult_y').fatigue).toEqual({ kai: 0, ren: 35 });
  });

  it('a list of onComplete.heat changes applies each in order on the first view, each kept within 0..overheatAt', () => {
    // Arrange: one raises kai to 과열 while ren is released (「첫 과열」's shape); the other clamps on the way.
    const both: SceneDef = { id: 'heat_both', kind: 'story', requires: [], script: 'heat_both', onComplete: { heat: [{ char: 'kai', delta: 100 }, { char: 'ren', delta: -100 }] } };
    const steps: SceneDef = { id: 'heat_steps', kind: 'story', requires: [], script: 'heat_steps', onComplete: { heat: [{ char: 'kai', delta: 90 }, { char: 'kai', delta: -30 }] } };
    const pk = withScenes(both, steps);

    // Act
    const out = play(pk, { ...newProgress(pk), fatigue: { kai: 20, ren: 35 } }, 'heat_both');
    const stepped = play(pk, { ...newProgress(pk), fatigue: { kai: 50 } }, 'heat_steps');

    // Assert: kai at 과열, ren at 0; and 50 + 90 stops at 100 before the −30, so 70 (the sum +60 at once would stop at 100)
    expect(out.fatigue).toEqual({ kai: T.overheatAt, ren: 0 });
    expect(stepped.fatigue.kai).toBe(T.overheatAt - 30);
  });

  it('the release comes before every change of a list', () => {
    const scene: SceneDef = {
      ...base.scenes.kai_adult_1, id: 'kai_adult_z', script: 'kai_adult_z',
      onComplete: { heat: [{ char: 'kai', delta: -10 }, { char: 'ren', delta: 25 }] },
    };
    const pk = withScenes(scene);
    expect(play(pk, { ...newProgress(pk), fatigue: { kai: 80, ren: 10 } }, 'kai_adult_z').fatigue).toEqual({ kai: 0, ren: 35 });
  });

  it('a change that moves nothing writes no entry: a negative one on no 히트, a positive one at 과열', () => {
    const scene: SceneDef = { id: 'heat_none', kind: 'story', requires: [], script: 'heat_none', onComplete: { heat: [{ char: 'ren', delta: -100 }, { char: 'kai', delta: 5 }] } };
    const pk = withScenes(scene);
    expect(play(pk, newProgress(pk), 'heat_none').fatigue).toEqual({ kai: 5 });
    expect(play(pk, { ...newProgress(pk), fatigue: { kai: T.overheatAt } }, 'heat_none').fatigue).toEqual({ kai: T.overheatAt });
  });

  it('a list applies once: a replay and a stand-in change no 히트', () => {
    // Arrange
    const scene: SceneDef = { id: 'heat_list', kind: 'story', requires: [], script: 'heat_list', onComplete: { heat: [{ char: 'kai', delta: 100 }, { char: 'ren', delta: -100 }] } };
    const pk = withScenes(scene, { ...scene, id: 'heat_stand', standIn: 'unloaded' });
    const p = { ...newProgress(pk), fatigue: { kai: 20, ren: 35 } };

    // Act
    const once = play(pk, p, 'heat_list');
    const again = play(pk, { ...once, fatigue: { kai: 10, ren: 40 } }, 'heat_list');
    const stand = play(pk, p, 'heat_stand');

    // Assert
    expect(once.fatigue).toEqual({ kai: T.overheatAt, ren: 0 });
    expect(again.fatigue).toEqual({ kai: 10, ren: 40 });
    expect(stand).toBe(p);
  });
});

// The merged data (PR 56's eight chapter 1 events, PR 55's rematch, the fixed sorties) under the
// world rules (design/world-rules.md §4): an attack is released inside its event, a place event
// releases nothing, a replay nothing.
describe('the base pack\'s chapter 1 events and 히트', () => {
  const base = loadBasePack();
  const attacks = Object.values(base.scenes).filter(sc => sc.kind === 'episode' && sc.episode?.type === 'attack');
  const places = Object.values(base.scenes).filter(sc => sc.kind === 'episode' && sc.episode?.type === 'place');
  /** Some 히트 on everyone an event of chapter 1 can name, none at 0 or at 과열. */
  const HEAT = { taeho: 40, ijun: 30, mujin: 55 };
  const warmed = (): Progress => ({ ...newProgress(base), fatigue: { ...HEAT } });
  const play = (p: Progress, id: string): Progress => finishStory(p, startStory(base.scenes[id].script, base), base.scenes[id], T);

  it('has the four attacks of PR 56, on the companion each one is about', () => {
    expect(Object.fromEntries(attacks.map(sc => [sc.id, sc.char]))).toEqual({
      ch1_ep_gym_attack: 'ijun', ch1_ep_redev_attack: 'taeho', ch1_ep_sauna_attack: 'taeho', ch1_ep_ballpark_attack: 'mujin',
    });
    for (const sc of attacks) expect(sc.onComplete, sc.id).toEqual({});
  });

  it('each attack, seen to its end the first time, releases its companion\'s 히트 to 0 and leaves the others', () => {
    for (const sc of attacks) {
      // Arrange
      const p = warmed();

      // Act
      const out = play(p, sc.id);

      // Assert
      expect(releasedBy(sc), sc.id).toBe(sc.char);
      expect(out.fatigue, sc.id).toEqual({ ...HEAT, [sc.char!]: 0 });
      expect(out.seenScenes, sc.id).toContain(sc.id);
      expect(p.fatigue, sc.id).toEqual(HEAT); // input untouched
    }
  });

  it('a place event releases nothing, whoever it is about', () => {
    expect(places).toHaveLength(4);
    for (const sc of places) {
      expect(releasedBy(sc), sc.id).toBeNull();
      expect(play(warmed(), sc.id).fatigue, sc.id).toEqual(HEAT);
    }
  });

  it('a replay of an attack releases nothing', () => {
    for (const sc of attacks) {
      // Arrange: seen once, then 히트 again
      const again = { ...play(warmed(), sc.id), fatigue: { ...HEAT } };

      // Act / Assert
      expect(play(again, sc.id), sc.id).toBe(again);
      expect(firstViewHeat(again, sc, T), sc.id).toEqual([]);
    }
  });

  it('the reward panel of an attack\'s first view reads "<이름> 히트 0", and none on a replay or at 0 히트', () => {
    for (const sc of attacks) {
      // Arrange: as StoryScene finish reads it (released while he had some, no calm)
      const p = warmed();
      const name = base.characters[sc.char!].name;

      // Act
      const first = bondReward(base, sc, { firstView: true, calm: null, released: (p.fatigue[sc.char!] ?? 0) > 0, heat: firstViewHeat(p, sc, T) }, null);
      const replay = bondReward(base, sc, { firstView: false, calm: null, released: false, heat: [] }, null);
      const cold = bondReward(base, sc, { firstView: true, calm: null, released: false, heat: firstViewHeat(newProgress(base), sc, T) }, null);

      // Assert
      expect(first?.gains, sc.id).toEqual([`${name} 히트 0`]);
      expect(replay, sc.id).toBeNull();
      expect(cold, sc.id).toBeNull();
    }
  });

  it('validates, and no run intro raises 히트: the first hunt\'s 「첫 출동」, the three 전담 의뢰, 무진\'s rematch and the fixed sorties included', () => {
    // Arrange: every run, and what each intro scene would do to 히트
    const intros = Object.values(base.runs).filter(r => r.intro).map(r => [r.id, sceneHeat(base.scenes[r.intro!.scene])] as const);

    // Act / Assert
    expect(validatePack(base)).toEqual([]);
    expect(base.runs.ch1_mujin.rematch).toBe('ch1_mujin_rematch');
    expect(base.runs.ch1_mujin_rematch).toBeDefined();
    expect(base.chapters.ch1.fixed).toEqual(['taeho', 'ijun']);
    expect(intros.map(([id]) => id)).toEqual(['ch1_hunt1', 'taeho_commission', 'ijun_commission', 'mujin_commission']);
    for (const [id, heat] of intros) expect(heat.filter(h => h.delta > 0), id).toEqual([]);
  });

  it('refuses an intro that raises 히트 on a hunt 태호 and 이준 are fixed on, lets one that only lowers it through; the rematch takes no intro', () => {
    // Arrange: 「첫 과열」 (taeho +100) in front of 찜질방, a story that lowers 히트 in front of it, and one in front of the rematch
    const raises = loadBasePack();
    raises.runs.ch1_sauna = { ...raises.runs.ch1_sauna, intro: { scene: 'ch1_firstheat' } };
    const lowers = loadBasePack();
    lowers.scenes.ch1_sauna_after = { ...lowers.scenes.ch1_sauna_after, onComplete: { heat: { char: 'taeho', delta: -20 } } };
    lowers.runs.ch1_sauna = { ...lowers.runs.ch1_sauna, intro: { scene: 'ch1_sauna_after' } };
    const rematch = loadBasePack();
    rematch.runs.ch1_mujin_rematch = { ...rematch.runs.ch1_mujin_rematch, intro: { scene: 'ch1_firstheat' } };

    // Act / Assert
    expect(validatePack(raises)).toEqual(['runs.ch1_sauna.intro: its scene raises 히트, which can stop the sortie it leads into']);
    expect(validatePack(lowers)).toEqual([]);
    // both rules speak: a rematch plays no intro (core/rematch.ts), and this one would raise 히트
    expect(validatePack(rematch)).toEqual(expect.arrayContaining([
      "runs.ch1_mujin.rematch: run 'ch1_mujin_rematch' has its own intro",
      'runs.ch1_mujin_rematch.intro: its scene raises 히트, which can stop the sortie it leads into',
    ]));
  });
});

describe('sceneHeat and firstViewHeat (onComplete.heat, one change or a list)', () => {
  const base = loadTestPack();
  const story = (id: string, heat: SceneDef['onComplete']['heat']): SceneDef => ({ id, kind: 'story', requires: [], script: id, onComplete: heat === undefined ? {} : { heat } });

  it('sceneHeat reads one change, a list, or none, in data order', () => {
    expect(sceneHeat(story('a', { char: 'kai', delta: 10 }))).toEqual([{ char: 'kai', delta: 10 }]);
    expect(sceneHeat(story('b', [{ char: 'kai', delta: 10 }, { char: 'ren', delta: -5 }]))).toEqual([{ char: 'kai', delta: 10 }, { char: 'ren', delta: -5 }]);
    expect(sceneHeat(story('c', undefined))).toEqual([]);
    expect(sceneHeat(story('d', []))).toEqual([]);
  });

  it('firstViewHeat gives the change finishStory makes, clamped, one entry per character, none where nothing moved', () => {
    // Arrange
    const scene = story('heat_list', [{ char: 'kai', delta: 90 }, { char: 'ren', delta: -100 }, { char: 'kai', delta: 30 }]);
    const p = { ...newProgress(base), fatigue: { kai: 40, ren: 35 } };

    // Act
    const heat = firstViewHeat(p, scene, T);

    // Assert: kai 40 → 100 (clamped) → 100, so +60; ren 35 → 0, so −35; the same as finishStory's result
    expect(heat).toEqual([{ char: 'kai', delta: 60 }, { char: 'ren', delta: -35 }]);
    expect(firstViewHeat({ ...p, fatigue: { kai: T.overheatAt } }, scene, T)).toEqual([]);
  });

  it('firstViewHeat counts after the release, and is empty on a replay and for a stand-in', () => {
    const adult: SceneDef = { ...base.scenes.kai_adult_1, onComplete: { heat: [{ char: 'kai', delta: -20 }, { char: 'ren', delta: 25 }] } };
    const p = { ...newProgress(base), fatigue: { kai: 80, ren: 10 } };
    // kai's release is the reward panel's own row; his −20 moves nothing after it
    expect(firstViewHeat(p, adult, T)).toEqual([{ char: 'ren', delta: 25 }]);
    expect(firstViewHeat({ ...p, seenScenes: [adult.id] }, adult, T)).toEqual([]);
    expect(firstViewHeat(p, { ...adult, standIn: 'missing' }, T)).toEqual([]);
  });
});

describe('line goto', () => {
  const GOTO: ScriptLine[] = [{ text: 'a' }, { text: 'b', goto: 3 }, { text: 'skipped' }, { text: 'd' }];

  it('advance follows a line goto; history and backlog keep what was read', () => {
    const pack = packWithScript(GOTO);
    let cur = step(startStory('t', pack), pack);
    cur = step(cur, pack);
    expect(cur.i).toBe(3);
    expect(backlog(cur, pack, 5).map((l) => l.text)).toEqual(['a', 'b', 'd']);
    expect(advance(cur, pack)).toBe('done');
    expect(atEnd(cur, pack)).toBe(true);
    expect(atEnd(step(startStory('t', pack), pack), pack)).toBe(false);
  });

  it('a goto out of range throws', () => {
    const pack = packWithScript([{ text: 'a', goto: 7 }, { text: 'b' }]);
    expect(() => advance(startStory('t', pack), pack)).toThrow(/goto 7/);
  });

  it('an end line ends even with a goto', () => {
    const pack = packWithScript([{ text: 'a', end: true, goto: 1 }, { text: 'b' }]);
    expect(advance(startStory('t', pack), pack)).toBe('done');
  });
});

describe('scriptSources (what goes in the bundle)', () => {
  it('holds no README and no held script', () => {
    const paths = Object.keys(scriptSources);
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.some((p) => p.endsWith('README.md'))).toBe(false);
    const ids = Object.values(scriptSources).map((md) => scriptIdOf(md));
    expect(ids).not.toContain('ch1_dispatch');
    expect(ids).not.toContain('ch1_overheat');
    expect(ids).toContain('ch1_intro');
  });
});

describe('ch1_intro (a frozen copy of the shipped md, so a script revision never breaks these)', () => {
  const base = loadTestPack();
  base.scripts.ch1_intro = mdScripts(
    { 'ch1-01-assignment-draft.md': readFileSync(resolve('tests/unit/fixtures/scripts/ch1-01-assignment-draft.md'), 'utf8') },
    new Set(['ch1_intro']), castOf(loadBasePack()),
  ).ch1_intro;
  const script = base.scripts.ch1_intro;
  const play = (cur: StoryCursor, picks: number[]): StoryCursor => {
    let c = cur;
    for (;;) {
      const n = advance(c, base, current(c, base).choice ? picks.shift() : undefined);
      if (n === 'done') return c;
      c = n;
    }
  };

  it('names the protagonist with {{user}} in a line and in a speaker', () => {
    expect(script.some((l) => l.text.includes('{{user}}'))).toBe(true);
    expect(script.some((l) => l.speaker === '{{user}}')).toBe(true);
  });

  it('either first choice reads on to the rejoin line, never through the other branch', () => {
    for (const pick of [0, 1]) {
      let cur = startStory('ch1_intro', base);
      while (!current(cur, base).choice) cur = step(cur, base);
      cur = step(cur, base, pick);
      const texts: string[] = [current(cur, base).text];
      for (let n = advance(cur, base); n !== 'done' && !current(n, base).text.startsWith('그리고 하나 더.'); n = advance(n, base)) {
        texts.push(current(n, base).text);
      }
      expect(texts.some((t) => t.startsWith('원래는 아니지.'))).toBe(pick === 0);
      expect(texts.some((t) => t.startsWith('오, 기합 좋고.'))).toBe(pick === 1);
    }
  });

  it('the second block\'s choices reach progress as affection, and the scene completes', () => {
    const end = play(startStory('ch1_intro', base), [0, 0]);
    expect(end.affectionDelta).toEqual({ ijun: 1 });
    const out = finishStory(newProgress(base), end, base.scenes.ch1_intro);
    expect(out.affection.ijun).toBe(1);
    expect(out.seenScenes).toEqual(['ch1_intro']);
    expect(play(startStory('ch1_intro', base), [1, 1]).affectionDelta).toEqual({ taeho: 1 });
  });
});

describe('mdScripts (the loader picks scripts by every id of a file)', () => {
  const hdr = (id: string) => `# t\n\n- 스크립트 ID: \`${id}\`\n\n---\n\n`;
  const two = `${hdr('a')}첫째.\n\n---\n\n## 뒤 (\`a_after\`)\n\n둘째.\n`;

  it('loads an id from a file\'s second script, and skips files with no wanted id', () => {
    const out = mdScripts({ 'x.md': two, 'bad.md': '깨진 파일' }, new Set(['a_after']), {});
    expect(Object.keys(out)).toEqual(['a_after']);
    expect(out.a_after).toEqual([{ text: '둘째.' }]);
  });

  it('throws naming both files when two sources hold the same wanted id', () => {
    expect(() => mdScripts({ '../../x/one.md': two, 'two.md': `${hdr('a_after')}셋째.` }, new Set(['a_after']), {})).toThrow(/a_after.*x\/one\.md.*two\.md/);
  });
});
