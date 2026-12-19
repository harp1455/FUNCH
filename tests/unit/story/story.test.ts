import { describe, expect, it } from 'vitest';
import { loadBasePack } from '../../../src/core/content';
import { newProgress } from '../../../src/core/progress';
import { advance, applyStory, backlog, current, startStory, type StoryCursor } from '../../../src/core/story';
import type { ContentPack, ScriptLine } from '../../../src/core/types';

/** Base pack clone with an extra synthetic script `t`. */
function packWithScript(script: ScriptLine[]): ContentPack {
  const p = structuredClone(loadBasePack());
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

  it('works with the base pack ch1_intro script', () => {
    const base = loadBasePack();
    let cur = startStory('ch1_intro', base);
    cur = step(cur, base);
    cur = step(cur, base);
    const next = step(cur, base, 0);
    expect(next.affectionDelta).toEqual({ kai: 1 });
  });
});

describe('applyStory', () => {
  it('merges flags and affection into a new Progress without mutating inputs', () => {
    const base = loadBasePack();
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
