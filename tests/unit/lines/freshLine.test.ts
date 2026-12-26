// Vitest: the care reactions keep away from lines a device showed lately (critique 28, 통합 할 일 5):
// a line never shown first, a "처음" line once, then the half shown longest ago; the memory kept
// beside the save reads back and stays small.
import { describe, expect, it } from 'vitest';
import { LINE_MEMORY_MAX, freshLine, lineKey, onceLine, parseLineMemory, rememberLine, type LineMemory } from '../../../src/core/lines';
import type { ScriptLine } from '../../../src/core/types';

const line = (text: string): ScriptLine => ({ speaker: 'kai', text });
const A = line('왔어?'), B = line('밥은 먹었어?'), C = line('오늘도 고생했다.'), FIRST = line('이런 얘기 한 건 처음이다.');
/** An rng that returns `v` every time. */
const always = (v: number) => () => v;
/** Shows `n` lines of `pool` one after another, as the care room would, from `memory`. */
function showMany(pool: ScriptLine[], n: number, rng: () => number, memory: LineMemory = {}): { shown: string[]; memory: LineMemory } {
  const shown: string[] = [];
  let m = memory;
  for (let i = 0; i < n; i++) {
    const l = freshLine(pool, m.p ?? [], rng)!;
    shown.push(l.text);
    m = rememberLine(m, 'p', l);
  }
  return { shown, memory: m };
}

describe('freshLine', () => {
  it('is null for an empty pool', () => {
    expect(freshLine([], [], Math.random)).toBeNull();
  });

  it('shows every line once before any line again', () => {
    // Arrange / Act: three draws that would all take the first line by index.
    const { shown } = showMany([A, B, C], 3, always(0));

    // Assert
    expect(new Set(shown).size).toBe(3);
  });

  it('never repeats the line just shown when the pool has another', () => {
    const { shown } = showMany([A, B], 8, always(0.99));
    for (let i = 1; i < shown.length; i++) expect(shown[i]).not.toBe(shown[i - 1]);
  });

  it('says a "처음" line first, and once only while there are others', () => {
    const { shown } = showMany([A, FIRST, B], 9, always(0));
    expect(shown[0]).toBe(FIRST.text);
    expect(shown.filter((t) => t === FIRST.text)).toHaveLength(1);
  });

  it('still shows a "처음" line when it is all the pool has', () => {
    const { shown } = showMany([FIRST], 3, always(0));
    expect(shown).toEqual([FIRST.text, FIRST.text, FIRST.text]);
  });

  it('draws from the half shown longest ago once every line has been shown', () => {
    // Arrange: A, B, C, D shown in that order (D last).
    const D = line('잘 자라.');
    const recent = [A, B, C, D].map(lineKey);

    // Act: the highest draw takes the last of the allowed half.
    const hi = freshLine([A, B, C, D], recent, always(0.99));
    const lo = freshLine([A, B, C, D], recent, always(0));

    // Assert
    expect(hi).toBe(B);
    expect(lo).toBe(A);
  });

  it('treats an edited line as a new one', () => {
    const recent = [lineKey(A)];
    expect(freshLine([line('왔어? 늦었네.'), A], recent, always(0.99))?.text).toBe('왔어? 늦었네.');
  });
});

describe('onceLine', () => {
  it('marks the lines with a once-word', () => {
    expect(onceLine(FIRST)).toBe(true);
    expect(onceLine(A)).toBe(false);
  });
});

describe('rememberLine / parseLineMemory', () => {
  it('keeps the newest last, one entry per line, at most LINE_MEMORY_MAX per pool', () => {
    let m: LineMemory = {};
    for (let i = 0; i < LINE_MEMORY_MAX + 5; i++) m = rememberLine(m, 'p', line(`줄 ${i}`));
    m = rememberLine(m, 'p', line(`줄 ${LINE_MEMORY_MAX + 2}`));
    expect(m.p).toHaveLength(LINE_MEMORY_MAX);
    expect(m.p.at(-1)).toBe(lineKey(line(`줄 ${LINE_MEMORY_MAX + 2}`)));
    expect(m.p.filter((k) => k === lineKey(line(`줄 ${LINE_MEMORY_MAX + 2}`)))).toHaveLength(1);
  });

  it('keeps a shown "처음" line remembered past LINE_MEMORY_MAX, so a long pool never says it twice', () => {
    // Arrange: the once-line and enough other lines to push it out of a plain last-N memory.
    const pool = [FIRST, ...Array.from({ length: LINE_MEMORY_MAX + 1 }, (_, i) => line(`다른 줄 ${i}`))];

    // Act: many draws, one after another, as the care room would make them.
    const { shown, memory } = showMany(pool, 3 * pool.length, always(0.99));

    // Assert: said once (the first time), and still remembered as said, beside the newest others.
    expect(shown.filter((t) => t === FIRST.text)).toEqual([FIRST.text]);
    expect(shown[0]).toBe(FIRST.text);
    expect(memory.p).toContain(lineKey(FIRST));
    expect(memory.p.filter((k) => k !== lineKey(FIRST))).toHaveLength(LINE_MEMORY_MAX);
  });

  it('keeps once-lines when reading back a memory longer than LINE_MEMORY_MAX', () => {
    const keys = [lineKey(FIRST), ...Array.from({ length: LINE_MEMORY_MAX + 3 }, (_, i) => lineKey(line(`줄 ${i}`)))];
    const back = parseLineMemory(JSON.stringify({ p: keys }));
    expect(back.p[0]).toBe(lineKey(FIRST));
    expect(back.p).toHaveLength(LINE_MEMORY_MAX + 1);
    expect(back.p.at(-1)).toBe(keys.at(-1));
  });

  it('reads back what it stored, and anything broken as nothing remembered', () => {
    const m = rememberLine({}, 'care_talk_kai', A);
    expect(parseLineMemory(JSON.stringify(m))).toEqual(m);
    expect(parseLineMemory(null)).toEqual({});
    expect(parseLineMemory('not json')).toEqual({});
    expect(parseLineMemory('[1,2]')).toEqual({});
    expect(parseLineMemory('{"a":[1],"b":["x"]}')).toEqual({ b: ['x'] });
  });
});
