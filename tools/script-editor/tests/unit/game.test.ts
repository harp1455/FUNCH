import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseEffects, toGame, type ScriptLine } from '../../src/core/game';
import { parse } from '../../src/core/parse';
import { DEFAULT_SETTINGS, type Settings } from '../../src/core/settings';

const fixture = (name: string) => parse(readFileSync(new URL(`../fixtures/${name}.md`, import.meta.url), 'utf8'));
const settings = (artKeys: Record<string, string> = {}): Settings => ({ ...DEFAULT_SETTINGS, artKeys });

/** Plays a script: follows fallthrough and the given choice picks, returns the texts read. */
function play(lines: ScriptLine[], picks: number[]): string[] {
  const read: string[] = [];
  let i = 0;
  for (let guard = 0; guard < 10_000; guard++) {
    const l = lines[i];
    read.push(l.text);
    if (l.choice) { i = l.choice[picks.shift() ?? 0].goto; continue; }
    if (l.end || i === lines.length - 1) return read;
    i += 1;
  }
  throw new Error('loop');
}

describe('parseEffects', () => {
  it('reads affection, flags and the rest', () => {
    expect(parseEffects('이준 호감도 +1')).toEqual({ affection: [{ name: '이준', delta: 1 }], flags: [], rest: [] });
    expect(parseEffects('태호 호감도 -2, 플래그 a b, 뭔가')).toEqual({ affection: [{ name: '태호', delta: -2 }], flags: ['a', 'b'], rest: ['뭔가'] });
    expect(parseEffects(null)).toEqual({ affection: [], flags: [], rest: [] });
  });
});

describe('toGame', () => {
  it('maps speech, player and narration lines', () => {
    const { scripts } = toGame(fixture('ch1-01'), settings());
    const lines = scripts.ch1_intro;
    expect(lines[0]).toMatchObject({ text: '합격 통지서에는 분명 이렇게 적혀 있었다.' });
    expect(lines[0].speaker).toBeUndefined();
    const player = lines.find(l => l.speaker === '{{user}}');
    expect(player?.text).toBe('오, 오늘 발령받은 담당관 {{user}}입니다!');
    expect(lines.find(l => l.speaker === '오 지부장')?.text).toBe('아, 왔어? 신입. 이름이… {{user}}. 그래, 맞네.');
  });

  it('takes bg keys from the table or makes a temp key', () => {
    const doc = fixture('ch1-01');
    const known = toGame(doc, settings({ '낡은 3층 건물 앞, 낮': 'bg_branch_front_day' }));
    expect(known.scripts.ch1_intro[0].bg).toBe('bg_branch_front_day');
    const temp = toGame(doc, settings());
    expect(temp.scripts.ch1_intro[0].bg).toBe('bg_todo_1');
    expect(temp.warnings.some(w => w.code === 'tempKey' && w.detail.includes('낡은 3층 건물 앞, 낮'))).toBe(true);
  });

  it('portrait follows the speaker until the background changes', () => {
    const lines = toGame(fixture('ch1-01'), settings()).scripts.ch1_intro;
    const i = lines.findIndex(l => l.speaker === '태호');
    expect(lines[i].portrait).toEqual([{ char: 'taeho', pos: 'center' }]);
    const after = lines.slice(i + 1).find(l => !l.speaker);
    expect(after?.portrait).toEqual([{ char: 'taeho', pos: 'center' }]);
    const bgLine = lines.findIndex((l, k) => k > i && l.bg !== undefined);
    if (bgLine > 0 && !lines[bgLine].speaker) expect(lines[bgLine].portrait).toBeUndefined();
  });

  it('carries choice effects as affection', () => {
    const lines = toGame(fixture('ch1-01'), settings()).scripts.ch1_intro;
    const withChoice = lines.filter(l => l.choice);
    const second = withChoice.find(l => l.choice!.some(c => c.affection));
    expect(second?.choice?.[0].affection).toEqual({ char: 'ijun', delta: 1 });
    expect(second?.choice?.[1].affection).toEqual({ char: 'taeho', delta: 1 });
  });

  it('every path ends and every goto is valid', () => {
    for (const name of ['ch1-01', 'ch1-02', 'ch1-04']) {
      for (const [id, lines] of Object.entries(toGame(fixture(name), settings()).scripts)) {
        const seen = new Set<number>();
        const stack = [0];
        while (stack.length) {
          const i = stack.pop()!;
          if (seen.has(i)) continue;
          seen.add(i);
          const l = lines[i];
          expect(l, `${name}/${id} line ${i}`).toBeDefined();
          if (l.choice) {
            expect(l.end, `${id}:${i} choice line has no end`).toBeUndefined();
            for (const c of l.choice) { expect(c.goto).toBeGreaterThanOrEqual(0); expect(c.goto).toBeLessThan(lines.length); stack.push(c.goto); }
          } else if (!l.end) {
            expect(i + 1, `${id}:${i} falls off the end without end:true`).toBeLessThan(lines.length);
            stack.push(i + 1);
          }
        }
      }
    }
  });

  it('copies the joined tail into each branch', () => {
    const lines = toGame(fixture('ch1-01'), settings()).scripts.ch1_intro;
    const a = play(lines, [0, 0]);
    const b = play(lines, [1, 1]);
    expect(a).toContain('원래는 아니지. 근데 우리 지부에 담당관이 몇 명 있는 줄 알아?');
    expect(a).not.toContain('오, 기합 좋고. 그 기합 석 달만 가면 내가 밥 산다.');
    expect(b).toContain('오, 기합 좋고. 그 기합 석 달만 가면 내가 밥 산다.');
    for (const path of [a, b]) {
      expect(path).toContain('그리고 하나 더. 이번 분기 토벌 실적을 못 채우면 우리 지부는 옆 지부랑 통폐합이야.');
      expect(path.at(-1)).toBe('두 사람의 시선이 나에게 모였다. 출근한 지 사십 분. 내 첫 업무는 폭주한 헬스장이었다.');
    }
  });

  it('options without branches share one target', () => {
    const doc = parse('**태호:** 고를래?\n\n> **선택지**\n> 1. 가 → 태호 호감도 +1\n> 2. 나\n\n**태호:** 그래.\n');
    const lines = toGame(doc, settings()).scripts.script_1;
    expect(lines).toHaveLength(2);
    expect(lines[0].choice?.map(c => c.goto)).toEqual([1, 1]);
    expect(lines[1].end).toBe(true);
  });

  it('system direction becomes narration and two scripts export separately', () => {
    const four = toGame(fixture('ch1-04'), settings()).scripts.ch1_overheat;
    expect(four.at(-1)).toMatchObject({ text: '숙소에서 「케어」를 할 수 있게 되었습니다', end: true });
    const two = toGame(fixture('ch1-02'), settings()).scripts;
    expect(Object.keys(two)).toEqual(['ch1_dispatch', 'ch1_dispatch_after']);
  });

  it('warns about lines over the limit', () => {
    const long = '가'.repeat(121);
    const { warnings } = toGame(parse(`${long}\n`), settings());
    expect(warnings.some(w => w.code === 'overLimit')).toBe(true);
    expect(warnings.some(w => w.code === 'noScriptId')).toBe(true);
  });
});
