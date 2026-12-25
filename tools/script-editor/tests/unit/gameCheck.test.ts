import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { castMap, checkForGame, explain } from '../../src/core/gameCheck';
import type { Item } from '../../src/core/model';
import { parse } from '../../src/core/parse';
import { DEFAULT_SETTINGS } from '../../src/core/settings';

const fixture = (name: string) => parse(readFileSync(new URL(`../fixtures/${name}.md`, import.meta.url), 'utf8'));
const doc = (body: string, header = '- 스크립트 ID: `t1`') => parse(`# 시험\n\n${header}\n\n---\n\n${body}\n`);
const items = (d: ReturnType<typeof parse>): Item[] => d.scripts[0].items;

describe('checkForGame (the game md parser)', () => {
  it('reads the chapter 1 drafts', () => {
    const ids = (n: string) => { const r = checkForGame(fixture(n), DEFAULT_SETTINGS); return r.ok ? r.scripts.map((s) => s.id) : r.message; };
    expect(ids('ch1-01')).toEqual(['ch1_intro']);
    expect(ids('ch1-02')).toEqual(['ch1_dispatch', 'ch1_dispatch_after']);
    expect(ids('ch1-04')).toEqual(['ch1_overheat']);
  });

  it('accepts empty branches that go on to (합류), as a new choice is written', () => {
    const r = checkForGame(doc('지문.\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n\n**(2 선택)**\n\n**(합류)**\n지문 둘.\n[장면 끝]'), DEFAULT_SETTINGS);
    expect(r.ok).toBe(true);
  });

  it('points at the memo row the game cannot show', () => {
    const d = doc('지문.\n- 메모: 나중에 고침\n지문 둘.');
    const r = checkForGame(d, DEFAULT_SETTINGS);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.line).toBe(8);
    expect(r.text).toBe('- 메모: 나중에 고침');
    expect(r.at).toEqual({ scriptIdx: 0, itemId: items(d)[1].id });
    expect(r.message).toContain('메모');
    expect(r.detail).toContain('memo line');
  });

  it('passes [메모: …] and empty [효과음: ] and [음악: ] rows, which the game never shows (critique 6)', () => {
    // Arrange
    const d = doc('[메모: 그림 자리]\n[효과음: ]\n지문.\n[음악:  ]\n**태호:** 왔어.\n[장면 끝]\n[메모: 다음 장면에서 이어짐]');

    // Act
    const r = checkForGame(d, DEFAULT_SETTINGS);

    // Assert
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.scripts).toEqual([{ id: 't1', lines: 2 }]);
  });

  it('points at a narration row with ** in it', () => {
    const d = doc('지문 **굵게** 지문.');
    const r = checkForGame(d, DEFAULT_SETTINGS);
    expect(!r.ok && r.at?.itemId).toBe(items(d)[0].id);
    expect(!r.ok && r.message).toContain('**');
  });

  it('flags a direction right before a choice', () => {
    const r = checkForGame(doc('지문.\n[연출: 번쩍]\n> **선택지**\n> 1. 가\n> 2. 나\n지문 둘.'), DEFAULT_SETTINGS);
    expect(!r.ok && r.message).toContain('배경·연출');
  });

  it('flags a choice with no line before it in its branch', () => {
    const body = '지문.\n> **선택지**\n> 1. 가\n> 2. 나\n**(1 선택)**\n> **선택지**\n> 1. 다\n> 2. 라\n지문.\n**(2 선택)**\n지문.\n**(합류)**\n끝 지문.';
    const r = checkForGame(doc(body), DEFAULT_SETTINGS);
    expect(!r.ok && r.message).toContain('선택지 바로 앞');
  });

  it('reads [CG: …] and [모습: …], and says in Korean what is wrong with one', () => {
    const say = (body: string) => { const r = checkForGame(doc(body), DEFAULT_SETTINGS); return r.ok ? 'ok' : r.message; };
    expect(say('[CG: cg_taeho_gym_01]\n지문.\n[CG: 닫기]\n[모습: 무진 수인]\n**무진:** 크르르…')).toBe('ok');
    expect(say('[CG: 태호가 운동하는 그림]\n지문.')).toContain('cg_로 시작하는 그림 키');
    expect(say('[모습: 무지 수인]\n지문.')).toContain('없는 이름이 있습니다: 무지');
    expect(say('[모습: 무진 늑대]\n지문.')).toContain('모르는 모습이 있습니다: 늑대');
    expect(say('[모습: 무진]\n지문.')).toContain('이름, 빈칸, 모습 순서');
    expect(say('[배경: 숙소 공용실, 밤] [CG: cg_taeho_gym_01]\n지문.')).toContain('한 줄에 하나씩');
  });

  it('names a header with no script id, pointing at no row', () => {
    const r = checkForGame(doc('지문.', '- 작성일: 오늘'), DEFAULT_SETTINGS);
    expect(!r.ok && r.message).toContain('스크립트 ID');
    expect(!r.ok && r.at).toBeNull();
  });

  it('reads affection names from the cast table', () => {
    const ok = checkForGame(doc('지문.\n> **선택지**\n> 1. 가 → 강태호 호감도 +1\n> 2. 나 → 이준 호감도 −1\n지문 둘.'), DEFAULT_SETTINGS);
    expect(ok.ok).toBe(true);
    const bad = checkForGame(doc('지문.\n> **선택지**\n> 1. 가 → 철수 호감도 +1\n> 2. 나\n지문 둘.'), DEFAULT_SETTINGS);
    expect(!bad.ok && bad.message).toContain('철수');
  });
});

describe('castMap / explain', () => {
  it('maps every name of a cast entry to its id', () => {
    const m = castMap(DEFAULT_SETTINGS);
    expect(m['태호']).toBe('taeho');
    expect(m['강태호']).toBe('taeho');
    expect(m['무진']).toBe('mujin');
  });

  it('falls back to a plain sentence for a message it does not know', () => {
    expect(explain('something new')).toBe('게임이 이 줄을 읽지 못합니다.');
  });
});

describe('checkForGame and the GPT review', () => {
  it('names option numbers written out of order instead of hiding them (M-01)', () => {
    const r = checkForGame(doc('문\n> **선택지**\n> 2. 나\n> 1. 가\n**(1 선택)**\n가\n**(2 선택)**\n나\n**(합류)**\n끝'), DEFAULT_SETTINGS);
    expect(!r.ok && r.message).toContain('번호');
  });

  it('stops on a fourth option, at that choice (M-06)', () => {
    const d = doc('문\n> **선택지**\n> 1. 가\n> 2. 나\n> 3. 다\n> 4. 라\n끝');
    const r = checkForGame(d, DEFAULT_SETTINGS);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toContain('3개까지');
    expect(r.at?.itemId).toBe(items(d)[1].id);
    expect(r.text).toBe('> **선택지**');
  });

  it('stops on one id used by two scripts (M-05)', () => {
    const r = checkForGame(doc('앞\n\n---\n\n## 둘 (`t1`)\n\n뒤'), DEFAULT_SETTINGS);
    expect(!r.ok && r.message).toContain('같은 스크립트 ID');
  });
});
