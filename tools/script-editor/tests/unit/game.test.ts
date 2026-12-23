import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseEffects, toGame } from '../../src/core/game';
import { parse } from '../../src/core/parse';
import { DEFAULT_SETTINGS, type Settings } from '../../src/core/settings';
import { pathProblem, readPath } from './support/paths';

const fixture = (name: string) => parse(readFileSync(new URL(`../fixtures/${name}.md`, import.meta.url), 'utf8'));
const settings = (artKeys: Record<string, string> = {}): Settings => ({ ...DEFAULT_SETTINGS, artKeys });
const md = (body: string) => parse(`# 시험\n\n- 스크립트 ID: \`t\`\n\n---\n\n${body}\n`);

describe('parseEffects (the game rules)', () => {
  it('reads affection, flags and the rest', () => {
    expect(parseEffects('이준 호감도 +1')).toEqual({ affection: [{ name: '이준', delta: 1 }], flags: [], rest: [] });
    expect(parseEffects('태호 호감도 -2, 플래그 a b, 뭔가')).toEqual({ affection: [{ name: '태호', delta: -2 }], flags: ['a', 'b'], rest: ['뭔가'] });
    expect(parseEffects(null)).toEqual({ affection: [], flags: [], rest: [] });
  });

  it('takes a space between sign and number, and wants a sign (review M-04)', () => {
    expect(parseEffects('태호 호감도 + 1').affection).toEqual([{ name: '태호', delta: 1 }]);
    expect(parseEffects('태호 호감도 −2').affection).toEqual([{ name: '태호', delta: -2 }]);
    expect(parseEffects('태호 호감도 1').rest).toEqual(['태호 호감도 1']);
  });
});

describe('toGame (pack JSON = the game reader output)', () => {
  it('maps speech, player and narration lines', () => {
    const lines = toGame(fixture('ch1-01'), settings()).scripts.ch1_intro;
    expect(lines[0]).toMatchObject({ text: '합격 통지서에는 분명 이렇게 적혀 있었다.' });
    expect(lines[0].speaker).toBeUndefined();
    expect(lines.find(l => l.speaker === '{{user}}')?.text).toBe('오, 오늘 발령받은 담당관 {{user}}입니다!');
    expect(lines.find(l => l.speaker === '오 지부장')?.text).toBe('아, 왔어? 신입. 이름이… {{user}}. 그래, 맞네.');
  });

  it('swaps a background description for its key, or keeps the description and says so', () => {
    const doc = fixture('ch1-01');
    expect(toGame(doc, settings({ '낡은 3층 건물 앞, 낮': 'bg_branch_front_day' })).scripts.ch1_intro[0].bg).toBe('bg_branch_front_day');
    const plain = toGame(doc, settings());
    expect(plain.scripts.ch1_intro[0].bg).toBe('낡은 3층 건물 앞, 낮');
    expect(plain.warnings.some(w => w.code === 'noBgKey' && w.detail.includes('낡은 3층 건물 앞, 낮'))).toBe(true);
    const own = toGame(md('[배경: bg_office_day]\n지문.'), settings()); // the script names the picture itself
    expect(own.scripts.t[0].bg).toBe('bg_office_day');
    expect(own.warnings).toEqual([]);
  });

  it('a portrait only on a known speaker, never carried to ??? or a terminal (review M-07)', () => {
    const lines = toGame(fixture('ch1-01'), settings()).scripts.ch1_intro;
    expect(lines.find(l => l.speaker === '태호')?.portrait).toEqual([{ char: 'taeho', pos: 'center' }]);
    for (const l of lines.filter(x => x.speaker === '???' || x.speaker === '단말기' || !x.speaker)) expect(l.portrait).toBeUndefined();
    const two = toGame(md('**태호:** 가\n**???:** 나'), settings()).scripts.t;
    expect(two[1].portrait).toBeUndefined();
  });

  it('puts characters on stage in the order [등장] names them, whoever speaks first (review M-11)', () => {
    const order = (body: string) => toGame(md(body), settings()).scripts.t.find(l => l.speaker)?.portrait?.map(p => p.char);
    expect(order('[등장: 태호, 이준]\n**태호:** 왔어.')).toEqual(['taeho', 'ijun']);
    expect(order('[등장: 태호, 이준]\n**이준:** 왔어.')).toEqual(['taeho', 'ijun']);
  });

  it('carries choice effects as affection', () => {
    const lines = toGame(fixture('ch1-01'), settings()).scripts.ch1_intro;
    const second = lines.filter(l => l.choice).find(l => l.choice!.some(c => c.affection));
    expect(second?.choice?.[0].affection).toEqual({ char: 'ijun', delta: 1 });
    expect(second?.choice?.[1].affection).toEqual({ char: 'taeho', delta: 1 });
    const spaced = toGame(md('문\n> **선택지**\n> 1. 가 → 태호 호감도 + 1\n끝'), settings()).scripts.t;
    expect(spaced[0].choice?.[0].affection).toEqual({ char: 'taeho', delta: 1 });
  });

  it('every path ends, with no loop, and joins are not copied', () => {
    for (const name of ['ch1-01', 'ch1-02', 'ch1-04']) {
      for (const [id, lines] of Object.entries(toGame(fixture(name), settings()).scripts)) {
        expect(pathProblem(lines), `${name}/${id}`).toBeNull();
      }
    }
    const lines = toGame(fixture('ch1-01'), settings()).scripts.ch1_intro;
    const join = '그리고 하나 더. 이번 분기 토벌 실적을 못 채우면 우리 지부는 옆 지부랑 통폐합이야.';
    expect(lines.filter(l => l.text === join)).toHaveLength(1);
    const a = readPath(lines, [0, 0]);
    const b = readPath(lines, [1, 1]);
    expect(b).toContain('오, 기합 좋고. 그 기합 석 달만 가면 내가 밥 산다.');
    expect(a).not.toContain('오, 기합 좋고. 그 기합 석 달만 가면 내가 밥 산다.');
    for (const path of [a, b]) {
      expect(path).toContain(join);
      expect(path.at(-1)).toBe('두 사람의 시선이 나에게 모였다. 출근한 지 사십 분. 내 첫 업무는 폭주한 헬스장이었다.');
    }
  });

  it('reaches the outer second branch after an inner choice that ended (review M-02)', () => {
    const lines = toGame(md('밖\n> **선택지**\n> 1. 가\n> 2. 나\n**(1 선택)**\n안\n> **선택지**\n> 1. 다\n**(1 선택)**\n다 끝\n[장면 끝]\n**(2 선택)**\n나 끝\n[장면 끝]'), settings()).scripts.t;
    expect(readPath(lines, [1])).toEqual(['밖', '나 끝']);
    expect(readPath(lines, [0, 0])).toEqual(['밖', '안', '다 끝']);
  });

  it('a system notice with no space after the colon is a line (review M-03)', () => {
    const lines = toGame(md('앞\n[시스템:공지]\n뒤'), settings()).scripts.t;
    expect(readPath(lines, [])).toEqual(['앞', '공지', '뒤']);
  });

  it('a direction becomes a caption, or a CG when the table gives it a cg_ key', () => {
    const lines = toGame(md('[연출: 샤워실]\n가\n[연출: 끔]\n나\n[연출: 바람이 분다]\n다'), settings({ 샤워실: 'cg_shower', 끔: '닫기' })).scripts.t;
    expect(lines[0]).toMatchObject({ text: '가', cg: 'cg_shower' });
    expect(lines[0].direction).toBeUndefined();
    expect(lines[1]).toMatchObject({ text: '나', cg: '' });
    expect(lines[2]).toMatchObject({ text: '다', direction: '바람이 분다' });
  });

  it('refuses two scripts with one id, as the game does (review M-05)', () => {
    expect(() => toGame(md('앞\n\n---\n\n## 둘 (`t`)\n\n뒤'), settings())).toThrow(/used twice/);
  });

  it('two scripts export separately and the last system notice ends the scene', () => {
    expect(Object.keys(toGame(fixture('ch1-02'), settings()).scripts)).toEqual(['ch1_dispatch', 'ch1_dispatch_after']);
    const four = toGame(fixture('ch1-04'), settings()).scripts.ch1_overheat;
    expect(four.at(-1)).toMatchObject({ text: '숙소에서 「케어」를 할 수 있게 되었습니다', end: true });
  });

  it('warns about lines over the limit', () => {
    const { warnings } = toGame(md('가'.repeat(121)), settings());
    expect(warnings.some(w => w.code === 'overLimit')).toBe(true);
  });
});
