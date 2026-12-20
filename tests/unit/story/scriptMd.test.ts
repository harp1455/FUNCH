import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ScriptMdError, parseScriptMd, scriptIdOf } from '../../../src/core/scriptMd';

const DIR = 'design/narrative/scripts';
const read = (f: string): string => readFileSync(resolve(DIR, f), 'utf8');
const CAST = { 태호: 'taeho', 이준: 'ijun', 강태호: 'taeho', 백이준: 'ijun' };

const world = parseScriptMd(read('ch0-world-intro-draft.md'), { file: 'ch0-world-intro-draft.md', cast: CAST });
const intro = parseScriptMd(read('ch1-01-assignment-draft.md'), { file: 'ch1-01-assignment-draft.md', cast: CAST });
const at = (start: string) => intro.lines.findIndex((l) => l.text.startsWith(start));

/** A minimal md script with `body` under the header. */
const md = (body: string): string => `# 시험 「시험」 대본\n\n- 스크립트 ID(예정): \`x\`\n\n---\n\n${body}\n`;
const parse = (body: string) => parseScriptMd(md(body), { file: 'x.md', cast: CAST });
const err = (body: string): string => {
  try { parse(body); } catch (e) { expect(e).toBeInstanceOf(ScriptMdError); return (e as Error).message; }
  throw new Error('did not throw');
};

describe('scriptIdOf', () => {
  it('reads the header id only', () => {
    expect(scriptIdOf(read('ch0-world-intro-draft.md'))).toBe('prologue_world');
    expect(scriptIdOf(read('ch1-01-assignment-draft.md'))).toBe('ch1_intro');
    expect(scriptIdOf(read('README.md'))).toBeNull();
    expect(scriptIdOf('# t\n---\n- 스크립트 ID: `later`')).toBeNull();
  });
});

describe('parseScriptMd: the prologue', () => {
  it('has its id and title, first line with the background and the last line ending the scene', () => {
    expect(world.id).toBe('prologue_world');
    expect(world.title).toBe('세계 소개');
    expect(world.lines[0]).toEqual({ text: '몇 해 전부터, 도시에 열이 고이기 시작했다.', bg: '검은 화면' });
    const last = world.lines[world.lines.length - 1];
    expect(last).toMatchObject({ text: '그리고 오늘, {{user}}의 첫 출근 날이다.', end: true });
    expect(last.direction).toBe('합격 통지서. 받는 사람 칸에 {{user}}');
  });
});

describe('parseScriptMd: 장면 1 발령', () => {
  it('has its id and title', () => {
    expect(intro.id).toBe('ch1_intro');
    expect(intro.title).toBe('발령');
  });

  it('keeps a direction with the line after it, and several joined', () => {
    const gate = intro.lines.find((l) => l.text.startsWith('…분수 대신'))!;
    expect(gate.direction).toBe("간판 클로즈업 — 「협회 제13지부」, '3' 자가 반쯤 떨어져 덜렁거린다");
    const gym = intro.lines.find((l) => l.text.startsWith('문을 열자'))!;
    expect(gym.bg).toBe('숙소 공용실 겸 운동 공간');
    expect(gym.direction).toBe('태호 등장 — 웃통을 벗고 바벨을 들고 있다');
  });

  it('puts a block of choices on the line before it, each option landing on its branch', () => {
    const q = intro.lines[at('신입한테 팀을')];
    expect(q.choice).toHaveLength(2);
    expect(q.choice![0].text).toBe('신입에게 팀을 맡기는 게 원래 그런가요?');
    expect(intro.lines[q.choice![0].goto].text).toMatch(/^원래는 아니지\./);
    expect(intro.lines[q.choice![1].goto].text).toMatch(/^오, 기합 좋고\./);
  });

  it('rejoins every branch at the 합류 line', () => {
    const join = at('그리고 하나 더.');
    expect(intro.lines[at('자네 하나야.')].goto).toBe(join);
    expect(intro.lines[at('전임자는 두 달')].goto).toBe(join);
    expect(intro.lines[at('원래는 아니지.')].goto).toBeUndefined(); // a line inside a branch flows on
  });

  it('gives the second block its affection effects, by character id', () => {
    const q = intro.lines.filter((l) => l.choice)[1];
    expect(q.choice![0]).toMatchObject({ text: '저는 석 달에 걸겠습니다.', affection: { char: 'ijun', delta: 1 } });
    expect(q.choice![1]).toMatchObject({ text: '(말없이 태호 뒤로 숨는다)', affection: { char: 'taeho', delta: 1 } });
    expect(intro.lines[q.choice![0].goto].text).toMatch(/^…하\. 석 달\?/);
    expect(intro.lines[q.choice![1].goto].text).toMatch(/^……나 방패 아닌데\./);
    const join = intro.lines[at('관할 구역')];
    expect(join.direction).toBe('경보음. 벽의 낡은 단말기에 붉은 불');
    expect(intro.lines[at('배짱은 있네')].goto).toBe(at('관할 구역'));
    expect(intro.lines[at('그렇게 말하면서도')].goto).toBe(at('관할 구역'));
  });

  it('reads a quoted line as the protagonist, without the quotes', () => {
    const l = intro.lines[at('오, 오늘 발령받은')];
    expect(l).toEqual({ speaker: '{{user}}', text: '오, 오늘 발령받은 담당관 {{user}}입니다!' });
  });

  it('gives a known speaker a centred portrait and an unknown one none', () => {
    expect(intro.lines[at('강태호. 여기')]).toMatchObject({ speaker: '태호', portrait: [{ char: 'taeho', pos: 'center' }] });
    const who = intro.lines[at('……누구.')];
    expect(who.speaker).toBe('???');
    expect(who.portrait).toBeUndefined();
    expect(intro.lines[at('앉을 데는')].portrait).toBeUndefined(); // 오 지부장 is no one in the cast
  });

  it('ends on the scene end line', () => {
    const last = intro.lines[intro.lines.length - 1];
    expect(last.end).toBe(true);
    expect(last.text).toMatch(/^두 사람의 시선/);
  });

  it('leaves {{user}} in a choice text for the display to fill', () => {
    expect(parse('질문?\n\n> **선택지**\n> 1. "{{user}}입니다"\n\n**(1 선택)**\n끝\n\n**(합류)**\n마지막').lines[0].choice![0].text).toBe('{{user}}입니다');
  });
});

describe('parseScriptMd: a writer\'s typo is an error naming file and line', () => {
  const ok = '질문?\n\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n일\n\n**(2 선택)**\n이\n\n**(합류)**\n끝';

  it('accepts the baseline', () => {
    expect(parse(ok).lines.map((l) => l.text)).toEqual(['질문?', '일', '이', '끝']);
  });

  it('a (3 선택) with two options', () => {
    expect(err(ok.replace('**(2 선택)**', '**(3 선택)**'))).toMatch(/^x\.md:\d+: .*3/);
  });

  it('a choice block with no line before it', () => {
    expect(err('> **선택지**\n> 1. 가\n\n**(1 선택)**\n일\n\n**(합류)**\n끝')).toMatch(/^x\.md:\d+:/);
  });

  it('a branch with no (합류)', () => {
    expect(err(ok.replace('**(합류)**\n', ''))).toMatch(/^x\.md:\d+:/);
    expect(err('질문?\n\n> **선택지**\n> 1. 가\n\n**(1 선택)**\n일')).toMatch(/^x\.md:\d+:/);
  });

  it('an option with no branch, and a branch twice', () => {
    expect(err(ok.replace('**(2 선택)**\n이\n\n', ''))).toMatch(/^x\.md:\d+:.*2/);
    expect(err(ok.replace('**(2 선택)**', '**(1 선택)**'))).toMatch(/^x\.md:\d+:/);
  });

  it('an unknown name in an effect, a stray (합류), an empty branch', () => {
    expect(err('질문?\n> **선택지**\n> 1. 가 → 누구 호감도 +1\n\n**(1 선택)**\n일\n**(합류)**\n끝')).toMatch(/^x\.md:\d+:.*누구/);
    expect(err('**(합류)**\n끝')).toMatch(/^x\.md:\d+:/);
    expect(err(ok.replace('일\n\n', ''))).toMatch(/^x\.md:\d+:/);
  });

  it('a direction with nothing after it, a missing header id, a missing ---', () => {
    expect(err('끝\n[연출: 혼자]')).toMatch(/^x\.md:\d+:/);
    expect(() => parseScriptMd('# t\n---\n끝', { file: 'y.md', cast: {} })).toThrow(/^y\.md:\d+: .*ID/);
    expect(() => parseScriptMd('# t\n- 스크립트 ID: `a`\n끝', { file: 'y.md', cast: {} })).toThrow(/^y\.md:\d+:/);
  });

  // the body starts at file line 7 (see the test below)
  it('a choice effect that does not read "→ 이름 호감도 +N"', () => {
    for (const bad of ['→ 이준 호감도 1', '→ 이준 호감 +1', '→ 이준 호감도 ＋1']) {
      expect(err(`질문?\n> **선택지**\n> 1. 가 ${bad}\n\n**(1 선택)**\n일\n**(합류)**\n끝`)).toMatch(/^x\.md:9:.*→/);
    }
  });

  it('a speaker line with the colon outside the bold', () => {
    expect(err('첫째.\n**태호**: 강태호.')).toMatch(/^x\.md:8:.*\*\*/);
  });

  it('a heading in the body', () => {
    expect(err('첫째.\n## 장면 2')).toMatch(/^x\.md:8:.*heading/);
  });

  it('a second --- in the body', () => {
    expect(err('첫째.\n\n---\n둘째.')).toMatch(/^x\.md:9:.*---/);
  });

  it('reports the 1-based file line of the problem', () => {
    // header is 5 lines (title, blank, id, blank, ---), then a blank: the body starts at line 7
    expect(err('> **선택지**\n> 1. 가')).toMatch(/^x\.md:7:/);
  });
});
