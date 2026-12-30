import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MUSIC_OFF, SOUND_NAME, ScriptMdError, parseScriptMd, parseScriptsMd, scriptIdOf, scriptIdsOf, soundKey } from '../../../src/core/scriptMd';

// The exact-text tests read frozen copies of the shipped md (tests/unit/fixtures/scripts), so the
// writer revising a script in design/narrative/scripts/ never turns CI red. Only the README is live.
const DIR = 'tests/unit/fixtures/scripts';
const read = (f: string): string => readFileSync(resolve(DIR, f), 'utf8');
const CAST = { 태호: 'taeho', 이준: 'ijun', 강태호: 'taeho', 백이준: 'ijun', 서도윤: 'doyun', 도윤: 'doyun', 무진: 'mujin', 한기석: 'giseok', 기석: 'giseok' };

const world = parseScriptMd(read('ch0-world-intro-draft.md'), { file: 'ch0-world-intro-draft.md', cast: CAST });
const intro = parseScriptMd(read('ch1-01-assignment-draft.md'), { file: 'ch1-01-assignment-draft.md', cast: CAST });
const at = (start: string) => intro.lines.findIndex((l) => l.text.startsWith(start));

/** A minimal md script with `body` under the header. */
const md = (body: string): string => `# 시험 「시험」 대본\n\n- 스크립트 ID(예정): \`x\`\n\n---\n\n${body}\n`;
/** Every success goes through here: no option may ever come out unrouted (goto -1). */
const routed = <T extends { lines: { choice?: { goto: number }[] }[] }>(p: T): T => {
  for (const l of p.lines) for (const c of l.choice ?? []) expect(c.goto).toBeGreaterThanOrEqual(0);
  return p;
};
const parse = (body: string) => routed(parseScriptMd(md(body), { file: 'x.md', cast: CAST }));
const err = (body: string): string => {
  try { parse(body); } catch (e) { expect(e).toBeInstanceOf(ScriptMdError); return (e as Error).message; }
  throw new Error('did not throw');
};

describe('scriptIdOf', () => {
  it('reads the header id only', () => {
    expect(scriptIdOf(read('ch0-world-intro-draft.md'))).toBe('prologue_world');
    expect(scriptIdOf(read('ch1-01-assignment-draft.md'))).toBe('ch1_intro');
    expect(scriptIdOf(readFileSync(resolve('design/narrative/scripts/README.md'), 'utf8'))).toBeNull();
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

  it('a branch twice', () => {
    expect(err(ok.replace('**(2 선택)**', '**(1 선택)**'))).toMatch(/^x\.md:\d+:/);
  });

  it('an unknown name in an effect, a stray (합류), an empty branch', () => {
    expect(err('질문?\n> **선택지**\n> 1. 가 → 누구 호감도 +1\n\n**(1 선택)**\n일\n**(합류)**\n끝')).toMatch(/^x\.md:\d+:.*누구/);
    expect(err('**(합류)**\n끝')).toMatch(/^x\.md:\d+:/);
    expect(err('질문?\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n일\n**(2 선택)**\n[장면 끝]')).toMatch(/^x\.md:\d+: branch \(2 선택\) has no line/);
    expect(err('질문?\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n일\n**(2 선택)**')).toMatch(/^x\.md:\d+: branch \(2 선택\) has no line/);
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

const ids = (md: string) => parseScriptsMd(md, { file: 'x.md', cast: CAST });
const texts = (body: string) => parse(body).lines.map((l) => l.text);

describe('the script editor\'s format (Task 5)', () => {
  it('reads all four frozen md drafts (the editor-parity coverage, held ones included)', () => {
    for (const f of ['ch0-world-intro-draft.md', 'ch1-01-assignment-draft.md', 'ch1-02-first-dispatch-draft.md', 'ch1-04-first-overheat-draft.md']) {
      expect(() => parseScriptsMd(read(f), { file: f, cast: CAST }), f).not.toThrow();
      for (const sc of parseScriptsMd(read(f), { file: f, cast: CAST })) routed(sc);
    }
    const f = 'ch1-02-first-dispatch-draft.md';
    expect(scriptIdsOf(read(f))).toEqual(['ch1_dispatch', 'ch1_dispatch_after']);
    const [d, after] = parseScriptsMd(read(f), { file: f, cast: CAST });
    expect(d.id).toBe('ch1_dispatch');
    expect(d.lines[d.lines.length - 1].end).toBe(true);
    expect(d.lines.filter((l) => l.choice).map((l) => l.choice!.length)).toEqual([2]);
    expect(after).toMatchObject({ id: 'ch1_dispatch_after', title: '토벌 후 마무리' });
    expect(after.lines[after.lines.length - 1].end).toBe(true);
  });

  it('G1/G2: a choice header with a description, effects as comma parts', () => {
    const o = (e: string) => parse(`질문?\n\n> **선택지 (튜토리얼: 아무거나)**\n> 1. 가 ${e}\n\n끝`).lines[0].choice![0];
    expect(o('→ 이준 호감도 +1, 플래그 ch1_brave')).toMatchObject({ affection: { char: 'ijun', delta: 1 }, set: ['ch1_brave'] });
    expect(o('→ 플래그 a b').set).toEqual(['a', 'b']);
    expect(o('→ 이준 호감도 −1').affection).toEqual({ char: 'ijun', delta: -1 });
    expect(o('→ 이준 호감도 -2').affection!.delta).toBe(-2);
  });

  it('G2: two 호감도 parts, an unknown part and an unknown name are errors on their line', () => {
    const bad = (e: string) => err(`질문?\n> **선택지**\n> 1. 가 ${e}\n\n끝`);
    expect(bad('→ 이준 호감도 +1, 태호 호감도 +1')).toMatch(/^x\.md:9:.*호감도/);
    expect(bad('→ 기분 좋음')).toMatch(/^x\.md:9:.*기분 좋음/);
    expect(bad('→ 없는사람 호감도 +1')).toMatch(/^x\.md:9:.*없는사람/);
    expect(bad('→ 플래그')).toMatch(/^x\.md:9:/);
  });

  it('G3: a block with no branches goes on to the next line', () => {
    const p = parse('질문?\n\n> **선택지**\n> 1. 가\n> 2. 나\n\n다음 줄.\n끝');
    expect(p.lines[0].choice!.map((c) => c.goto)).toEqual([1, 1]);
    expect(() => parse('질문?\n\n> **선택지**\n> 1. 가\n\n**(합류)**\n끝')).toThrow(/^x\.md:\d+: 갈래 없는 선택지 뒤 \(합류\)/);
  });

  it('G5: a branch that ends needs no goto; the other joins', () => {
    const p = parse('질문?\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n일\n[장면 끝]\n\n**(2 선택)**\n이\n\n**(합류)**\n끝');
    expect(texts('질문?\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n일\n[장면 끝]\n\n**(2 선택)**\n이\n\n**(합류)**\n끝')).toEqual(['질문?', '일', '이', '끝']);
    expect(p.lines[1]).toMatchObject({ end: true });
    expect(p.lines[1].goto).toBeUndefined();
    expect(p.lines[2].goto).toBe(3);
  });

  it('G5: an end marker may be any [..] line that is not a directive', () => {
    const l = parse('끝났다.\n[→ 토벌 ① 「폭주 헬스장」]').lines;
    expect(l[0].end).toBe(true);
    expect(parse('끝났다.\n[장면 끝 → `ch1_intro`]').lines[0].end).toBe(true);
  });

  it('G5: when every path ended, the script ends at (합류) and a line after it is an error', () => {
    const all = '질문?\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n일\n[장면 끝]\n**(2 선택)**\n이\n[장면 끝]\n**(합류)**';
    expect(parse(all).lines.map((l) => l.end)).toEqual([undefined, true, true]);
    expect(parse(all.replace('**(합류)**', '')).lines).toHaveLength(3);
    expect(err(`${all}\n더 있다`)).toMatch(/^x\.md:\d+: text after/);
  });

  it('G6: a choice nested in a branch rejoins inside, then the outer branch goes on to the outer join', () => {
    const p = parse([
      '질문?', '> **선택지**', '> 1. 가', '> 2. 나', '',
      '**(1 선택)**', '일', '> **선택지**', '> 1. 가가', '> 2. 나나', '',
      '**(1 선택)**', '일일', '**(2 선택)**', '일이', '**(합류)**', '일 뒤', '',
      '**(2 선택)**', '이', '**(합류)**', '마지막',
    ].join('\n'));
    const t = p.lines.map((l) => l.text);
    const at = (x: string) => t.indexOf(x);
    expect(p.lines[at('일')].choice!.map((c) => c.goto)).toEqual([at('일일'), at('일이')]);
    expect(p.lines[at('일일')].goto).toBe(at('일 뒤'));
    expect(p.lines[at('일이')].goto).toBe(at('일 뒤'));
    expect(p.lines[at('일 뒤')].goto).toBe(at('마지막'));
    expect(p.lines[at('이')].goto).toBe(at('마지막'));
    expect(p.lines[0].choice!.map((c) => c.goto)).toEqual([at('일'), at('이')]);
  });

  it('G6: an inner block with no branches settles, so the outer markers still match the outer block', () => {
    const p = parse('질문?\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n일\n> **선택지**\n> 1. 안\n\n안 뒤.\n**(2 선택)**\n이\n**(합류)**\n마지막');
    const t = p.lines.map((l) => l.text);
    expect(p.lines[t.indexOf('일')].choice![0].goto).toBe(t.indexOf('안 뒤.'));
    expect(p.lines[t.indexOf('안 뒤.')].goto).toBe(t.indexOf('마지막'));
    expect(p.lines[0].choice![1].goto).toBe(t.indexOf('이'));
  });

  it('G4: an option without a branch goes to the (합류) line; without (합류) it is an error', () => {
    const p = parse('질문?\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n일\n**(합류)**\n끝');
    expect(p.lines[0].choice!.map((c) => c.goto)).toEqual([1, 2]);
    expect(p.lines[1].goto).toBe(2);
    expect(err('질문?\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n일\n[장면 끝]')).toMatch(/^x\.md:\d+: .*2/);
  });

  it('G7: --- plus a ## heading with an id starts the next script', () => {
    const two = ids(`${md('첫째.')}\n---\n\n## 마무리 (\`x_after\`)\n\n둘째.\n`);
    expect(two.map((s) => [s.id, s.title])).toEqual([['x', '시험'], ['x_after', '마무리']]);
    expect(two[1].lines).toEqual([{ text: '둘째.' }]);
    expect(scriptIdsOf(`${md('첫째.')}\n---\n\n## 마무리 (\`x_after\`)\n둘째.`)).toEqual(['x', 'x_after']);
    expect(parseScriptMd(`${md('첫째.')}\n---\n## 마무리 (\`x_after\`)\n둘째.`, { file: 'x.md', cast: CAST }).id).toBe('x');
  });

  it('G7: a lone ---, a ## heading with no id, a ## with no --- are errors', () => {
    expect(() => ids(`${md('첫째.')}\n---\n둘째.`)).toThrow(/^x\.md:\d+: .*---/);
    expect(() => ids(`${md('첫째.')}\n---`)).toThrow(/^x\.md:\d+: .*---/);
    expect(() => ids(`${md('첫째.')}\n---\n## 마무리\n둘째.`)).toThrow(/^x\.md:\d+: .*id/);
    expect(() => ids(`${md('첫째.')}\n## 마무리 (\`y\`)\n둘째.`)).toThrow(/^x\.md:\d+: .*heading/);
    expect(() => ids(`${md('첫째.')}\n---\n## 마무리 (\`x\`)\n둘째.`)).toThrow(/used twice/);
  });
});

/** Rows given as one string, ` / ` between them. */
const rows = (r: string): string => r.split(' / ').join('\n');
const HEAD = 'q / > **선택지** / > 1. 가 / > 2. 나 / ';

describe('review round 1: nothing loads silently wrong', () => {
  it('I1/P1: an inner option with no branch and nowhere to go is an error', () => {
    expect(err(rows(`${HEAD}**(1 선택)** / 일 / > **선택지** / > 1. a / > 2. b / **(1 선택)** / 일a / [장면 끝] / **(합류)** / **(2 선택)** / 이 / [장면 끝]`)))
      .toMatch(/^x\.md:\d+: option 2 of the choice at line 13 has nowhere to go/);
  });

  it('I1/P1b: the scene end where a loose inner option would rejoin names the inner choice', () => {
    expect(err(rows(`${HEAD}**(2 선택)** / 이 / **(1 선택)** / 일 / > **선택지** / > 1. a / > 2. b / **(1 선택)** / 일a / [장면 끝] / **(합류)** / **(합류)** / [장면 끝]`)))
      .toMatch(/^x\.md:23: the scene ends where option 2 of the choice at line 15 would rejoin/);
  });

  it('I1/P2: the same one level deeper, closed by an outer (2 선택), is an error', () => {
    expect(err(rows(`${HEAD}**(1 선택)** / o / > **선택지** / > 1. x / > 2. y / **(1 선택)** / ma / > **선택지** / > 1. a / > 2. b / **(1 선택)** / ia / [장면 끝] / **(합류)** / **(2 선택)** / yb / [장면 끝] / **(2 선택)** / 나2 / [장면 끝]`)))
      .toMatch(/^x\.md:\d+:/);
  });

  it('I2/L1: a [시스템] is its own line on its path, never carried onto the next branch', () => {
    const p = parse(rows(`${HEAD}**(1 선택)** / 일 / [시스템: 일 알림] / **(2 선택)** / 이 / **(합류)** / 끝`));
    expect(p.lines.map((l) => l.text)).toEqual(['q', '일', '일 알림', '이', '끝']);
    expect(p.lines.some((l) => l.direction)).toBe(false);
    expect(p.lines[2].goto).toBe(4);
    expect(p.lines[0].choice!.map((c) => c.goto)).toEqual([1, 3]);
  });

  it('I2/L2-L4: a bg or direction pending at a fork is an error on its own row', () => {
    expect(err(rows(`${HEAD}**(1 선택)** / 일 / **(2 선택)** / 이 / [배경: 밤] / **(합류)** / 끝`))).toMatch(/^x\.md:15: /);
    expect(err(rows('q / [연출: 번쩍] / > **선택지** / > 1. 가 / > 2. 나 / **(1 선택)** / 일 / **(2 선택)** / 이 / **(합류)** / 끝'))).toMatch(/^x\.md:8: /);
    expect(err(rows('q / > **선택지** / > 1. 가 / > 2. 나 / [연출: 번쩍] / **(1 선택)** / 일 / **(2 선택)** / 이 / **(합류)** / 끝'))).toMatch(/^x\.md:11: /);
    expect(err(rows(`${HEAD}**(1 선택)** / 일 / [연출: 번쩍] / **(2 선택)** / 이 / **(합류)** / 끝`))).toMatch(/^x\.md:\d+: /);
  });

  it('I3/R8: a (합류) right after a branch-less inner block closes the enclosing block; at top level it is an error', () => {
    const p = parse(rows(`${HEAD}**(2 선택)** / 이 / **(1 선택)** / 일 / > **선택지** / > 1. 안 / > 2. 밖 / **(합류)** / 끝`));
    const t = p.lines.map((l) => l.text);
    expect(t).toEqual(['q', '이', '일', '끝']);
    expect(p.lines[2].choice!.map((c) => c.goto)).toEqual([3, 3]);
    expect(p.lines[1].goto).toBe(3);
    expect(err('q / > **선택지** / > 1. 가 / **(합류)** / 끝'.split(' / ').join('\n'))).toMatch(/^x\.md:\d+: 갈래 없는 선택지 뒤/);
  });

  it('I4a/R9: a colon-less bracket is an end only as [장면 끝…] or [→ …]; any other is an error', () => {
    expect(err(rows(`${HEAD}**(1 선택)** / 일 / [연출 번쩍] / **(2 선택)** / 이 / **(합류)** / 끝`))).toMatch(/^x\.md:\d+: .*\[연출 번쩍\]/);
    expect(err('첫째.\n[그냥 메모]')).toMatch(/^x\.md:8: /);
    expect(parse('첫째.\n[장면 끝 → 장면 2]').lines[0].end).toBe(true);
    expect(parse('첫째.\n[→ 토벌 ① 「폭주 헬스장」]').lines[0].end).toBe(true);
    expect(parse('첫째.\n[장면 끝 → `ch1_intro`]').lines[0].end).toBe(true);
  });
});

describe('a system notice (R7)', () => {
  it('is always a line of its own, also right before the scene end', () => {
    expect(parse('첫째.\n[시스템: 케어가 열렸습니다]\n[장면 끝]').lines).toEqual([{ text: '첫째.' }, { text: '케어가 열렸습니다', end: true }]);
    expect(parse('첫째.\n[연출: 혼자]\n[시스템: 알림]\n둘째.').lines).toEqual([{ text: '첫째.' }, { text: '알림', direction: '혼자' }, { text: '둘째.' }]);
    expect(err('첫째.\n[연출: 혼자]\n[장면 끝]')).toMatch(/^x\.md:\d+:/);
  });
});

describe('final review: the editor\'s default shapes and unreadable lines', () => {
  it('F2: an empty branch closed by the next marker or by (합류) sends its option to the join', () => {
    const one = parse('질문?\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n\n**(2 선택)**\n이\n\n**(합류)**\n끝');
    expect(one.lines.map((l) => l.text)).toEqual(['질문?', '이', '끝']);
    expect(one.lines[0].choice!.map((c) => c.goto)).toEqual([2, 1]);
    expect(one.lines[1].goto).toBe(2);
    const last = parse('질문?\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n일\n\n**(2 선택)**\n\n**(합류)**\n끝');
    expect(last.lines[0].choice!.map((c) => c.goto)).toEqual([1, 2]);
    expect(last.lines[1].goto).toBe(2);
  });

  it('F2: every branch empty sends every option to the join', () => {
    const p = parse('질문?\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n\n**(2 선택)**\n\n**(합류)**\n끝');
    expect(p.lines.map((l) => l.text)).toEqual(['질문?', '끝']);
    expect(p.lines[0].choice!.map((c) => c.goto)).toEqual([1, 1]);
  });

  it('F2: an empty branch at an end marker or at the end of the file stays an error', () => {
    expect(err('질문?\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n일\n**(2 선택)**\n[장면 끝]')).toMatch(/^x\.md:\d+: branch \(2 선택\) has no line/);
    expect(err('질문?\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n일\n**(2 선택)**')).toMatch(/^x\.md:\d+: branch \(2 선택\) has no line/);
  });

  it('F3: a memo-like line (list dash, html comment, table row, code fence) is an error', () => {
    for (const memo of ['- 메모', '<!-- TODO -->', '| a | b |', '```']) {
      expect(err(`첫째.\n${memo}\n둘째.`), memo).toMatch(/^x\.md:8: .*memo/);
    }
    expect(texts('첫째.\n-- 둘째.\n…없다')).toEqual(['첫째.', '-- 둘째.', '…없다']);
  });

  it('F7: a speaker, quoted, system or option with no text is an error on its line', () => {
    expect(err('첫째.\n**태호:**')).toMatch(/^x\.md:8: .*no text/);
    expect(err('첫째.\n""')).toMatch(/^x\.md:8: .*no text/);
    expect(err('첫째.\n[시스템: ]')).toMatch(/^x\.md:8: .*no text/);
    expect(err('질문?\n> **선택지**\n> 1. \n\n끝')).toMatch(/^x\.md:9: .*no text/);
    expect(err('질문?\n> **선택지**\n> 1. "" → 이준 호감도 +1\n\n끝')).toMatch(/^x\.md:9: .*no text/);
  });
});

describe('stage directives [등장] / [퇴장] (spec 2026-12-21-lobby-care-overheat §6)', () => {
  it('[등장: …] puts the named characters on the next line in the order it names them, whoever speaks first', () => {
    const order = (md: string) => parse(md).lines[0].portrait!.map(x => x.char);
    // review M-11: the first speaker used to go to the end of the list (the right of the stage)
    expect(order('[등장: 태호, 이준]\n\n**태호:** 왔어.')).toEqual(['taeho', 'ijun']);
    expect(order('[등장: 태호, 이준]\n\n**이준:** 왔어.')).toEqual(['taeho', 'ijun']);
    expect(order('[등장: 태호, 이준, 도윤]\n\n**태호:** 왔어.')).toEqual(['taeho', 'ijun', 'doyun']);
    expect(order('[등장: 태호, 이준, 도윤]\n\n**이준:** 왔어.')).toEqual(['taeho', 'ijun', 'doyun']);
    expect(order('[등장: 태호, 이준, 도윤]\n\n**도윤:** 왔어.')).toEqual(['taeho', 'ijun', 'doyun']);
    expect(parse('[등장: 태호, 이준]\n\n**태호:** 왔어.').lines[0].portrait).toEqual([{ char: 'taeho', pos: 'center' }, { char: 'ijun', pos: 'center' }]);
  });

  it('a speaker [등장: …] does not name comes on after the named ones', () => {
    expect(parse('[등장: 이준]\n\n**태호:** 왔어.').lines[0].portrait!.map(x => x.char)).toEqual(['ijun', 'taeho']);
  });

  it('[퇴장: …] marks the next line\'s exit; 모두 clears the stage; neither is a caption', () => {
    const p = parse('**태호:** 간다.\n\n[퇴장: 태호]\n\n조용해졌다.\n\n[퇴장: 모두]\n\n끝.');
    expect(p.lines[1]).toEqual({ text: '조용해졌다.', exit: ['taeho'] });
    expect(p.lines[2]).toEqual({ text: '끝.', exit: ['*'] });
  });

  it('an unknown name, or a stage directive with no line after it, is an error', () => {
    expect(err('[등장: 태후]\n\n지문.')).toMatch(/unknown name '태후' in \[등장: …\]/);
    expect(err('지문.\n\n[퇴장: 태호]')).toMatch(/a directive with no line after it/);
  });
});

describe('pictures in the md: [CG: …] and [모습: …]', () => {
  it('[CG: 키] opens the CG on the next line and [CG: 닫기] closes it; neither is a caption', () => {
    const { lines } = parse('[CG: cg_taeho_gym_01]\n[연출: 열기]\n\n첫째.\n\n[CG: 닫기]\n\n둘째.');
    expect(lines).toEqual([{ text: '첫째.', cg: 'cg_taeho_gym_01', direction: '열기' }, { text: '둘째.', cg: '' }]);
  });

  it('[모습: 이름 모습] gives the speaker his look, or brings the one it names on stage in it', () => {
    const portrait = (md: string) => parse(md).lines[0].portrait;
    expect(portrait('[모습: 무진 수인]\n\n**무진:** 크르르…')).toEqual([{ char: 'mujin', pos: 'center', pose: 'beast_neutral' }]);
    expect(portrait('[모습: 무진 기본]\n\n털이 걷혔다.')).toEqual([{ char: 'mujin', pos: 'center', pose: 'default_neutral' }]);
    expect(portrait('[등장: 태호, 무진]\n[모습: 무진 beast_smile, 태호 기본]\n\n**태호:** 왔어.')).toEqual([
      { char: 'taeho', pos: 'center', pose: 'default_neutral' }, { char: 'mujin', pos: 'center', pose: 'beast_smile' },
    ]);
  });

  it('a CG that is no picture key, an unknown name or look, or a look with nothing after it is an error', () => {
    expect(err('[CG: 태호 운동]\n\n지문.')).toMatch(/^x\.md:7: \[CG: …\] takes a picture key/);
    expect(err('[모습: 무지 수인]\n\n지문.')).toMatch(/unknown name '무지' in \[모습: …\]/);
    expect(err('[모습: 무진 늑대]\n\n지문.')).toMatch(/unknown look '늑대'/);
    expect(err('[모습: 무진]\n\n지문.')).toMatch(/takes a name and a look/);
    expect(err('지문.\n\n[CG: 닫기]')).toMatch(/a directive with no line after it/);
    expect(err('지문.\n\n[모습: 무진 수인]')).toMatch(/a directive with no line after it/);
  });

  it('two directives on one line are an error, so the second is never lost in the first one\'s text', () => {
    expect(err('[배경: 숙소 공용실, 밤] [CG: cg_taeho_gym_01]\n\n지문.')).toMatch(/^x\.md:7: two directives on one line/);
    expect(err('[연출: 열기][모습: 무진 수인]\n\n지문.')).toMatch(/two directives on one line/);
    expect(parse('[연출: 표지판 [출입 금지] 앞]\n\n지문.').lines[0].direction).toBe('표지판 [출입 금지] 앞');
  });
});

describe('notes the screen never shows: [메모: …], [효과음: …] and [음악: …] (critique 6)', () => {
  it('a memo is left out: no line, no caption, and it waits for nothing', () => {
    expect(parse('[메모: 협회 문장이 크게 뜬다]\n첫째.\n[메모: 그림 주문 — 받는 사람 칸에 {{user}}]')).toMatchObject({
      lines: [{ text: '첫째.' }],
    });
    expect(parse('[메모: 협회 문장]\n첫째.').lines[0].direction).toBeUndefined();
    // anywhere a writer may leave one: before a choice, between branches, at the end of the script
    const p = parse('질문?\n[메모: 고르기 전]\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n일\n[메모: 갈래 끝]\n**(2 선택)**\n이\n\n**(합류)**\n끝\n[메모: 마지막]');
    expect(p.lines.map((l) => l.text)).toEqual(['질문?', '일', '이', '끝']);
  });

  it('an empty memo, or an empty sound cue left as a placeholder, is no error', () => {
    expect(parse('[메모: ]\n첫째.').lines).toEqual([{ text: '첫째.' }]);
    expect(parse('[효과음: ]\n첫째.\n[음악: ]').lines).toEqual([{ text: '첫째.' }]);
    expect(parse('[효과음:]\n첫째.').lines).toEqual([{ text: '첫째.' }]);
  });

  it('a sound cue whose value is no sound name (Korean words) is not a caption: it stays silent and hidden', () => {
    expect(parse('[효과음: 경보음]\n[음악: 긴박한 곡]\n[연출: 경보음]\n첫째.').lines).toEqual([{ text: '첫째.', direction: '경보음' }]);
  });

  it('another empty directive is still an error', () => {
    expect(err('첫째.\n[연출: ]\n둘째.')).toMatch(/^x\.md:8: a directive with no text/);
    expect(err('첫째.\n[배경: ]\n둘째.')).toMatch(/^x\.md:8: a directive with no text/);
  });

  it('a memo with another directive after it on its line is refused, never swallowing that one', () => {
    expect(err('지문 하나.\n[메모: 그림] [배경: 옥상]\n지문 둘.')).toMatch(/^x\.md:8: two directives on one line/);
    expect(err('[메모: 그림 자리] [CG: cg_taeho_gym_01]\n첫째.')).toMatch(/two directives on one line/);
    expect(err('[효과음: 쿵][연출: 흔들림]\n첫째.')).toMatch(/two directives on one line/);
  });

  it('a memo after the last option of a choice block is fine, but not one inside the block (the editor would read it apart)', () => {
    const p = parse('질문?\n> **선택지**\n> 1. 가\n> 2. 나\n[메모: 끝]\n끝.');
    expect(p.lines[0].choice!.map((o) => o.text)).toEqual(['가', '나']);
    expect(err('질문?\n> **선택지**\n> 1. 가\n[메모: 사이]\n> 2. 나\n끝.')).toMatch(/a ">" line outside a choice block/);
    expect(err('질문?\n> **선택지**\n[메모: 고르는 곳]\n> 1. 가\n끝.')).toMatch(/a choice block with no options/);
  });

  it('a memo between a `---` and the heading of the next script is refused, so script ids are read one way everywhere', () => {
    let message = '';
    try { parseScriptsMd(md('첫째.') + '\n---\n\n[메모: 다음 대본]\n\n## 「둘」 (`u`)\n\n둘째.\n', { file: 'x.md', cast: CAST }); } catch (e) { message = (e as Error).message; }
    expect(message).toMatch(/a `---` line in the body/);
  });
});

describe('sound cues and screen effects (통합 할 일 13, spec 2026-12-30-sound-design rules 8, 9, 11)', () => {
  const CHOICE = '질문?\n> **선택지**\n> 1. 가\n> 2. 나';

  it('a sound name is the picture rule, and a cue takes its value\'s first word when it is one', () => {
    expect('sfx_door_2').toMatch(SOUND_NAME);
    expect('Sfx_door').not.toMatch(SOUND_NAME);
    expect(soundKey('sfx_door 문 여는 소리')).toBe('sfx_door');
    expect(soundKey('  bgm_rain  ')).toBe('bgm_rain');
    expect([soundKey(''), soundKey('문 여는 소리'), soundKey('✎ sfx_door'), soundKey('sfx_door✎'), soundKey(MUSIC_OFF)]).toEqual([null, null, null, null, null]);
  });

  it('[효과음: 이름] goes on the next line, the words after the name being a note', () => {
    expect(parse('[효과음: sfx_door 문 여는 소리]\n첫째.\n둘째.').lines).toEqual([{ text: '첫째.', sfx: ['sfx_door'] }, { text: '둘째.' }]);
  });

  it('[음악: 이름] goes on the next line, and [음악: 끄기] is music off', () => {
    expect(parse('[음악: bgm_rain 빗소리 곡]\n첫째.\n[음악: 끄기 여기서 조용히]\n둘째.').lines).toEqual([
      { text: '첫째.', music: 'bgm_rain' }, { text: '둘째.', music: '' },
    ]);
  });

  it('cues before one line add up: every effect in order, the last music', () => {
    expect(parse('[효과음: sfx_a]\n[음악: bgm_x]\n[효과음: sfx_b]\n[음악: bgm_y]\n첫째.').lines).toEqual([
      { text: '첫째.', sfx: ['sfx_a', 'sfx_b'], music: 'bgm_y' },
    ]);
  });

  it('an empty cue, Korean words or a ✎ note makes no field, as before', () => {
    expect(parse('[효과음: ]\n[효과음: 문 소리]\n[효과음: ✎ sfx_door]\n[음악: ✎]\n[음악: 긴박한 곡]\n[음악: Bgm_Rain]\n첫째.').lines).toEqual([{ text: '첫째.' }]);
  });

  it('a cue waits through the directives of its line and holds nothing up', () => {
    expect(parse('[효과음: sfx_wind]\n[배경: 옥상]\n[연출: 바람]\n첫째.').lines).toEqual([{ text: '첫째.', bg: '옥상', direction: '바람', sfx: ['sfx_wind'] }]);
    expect(parse('[효과음: sfx_beep]\n[시스템: 경보]\n첫째.').lines).toEqual([{ text: '경보', sfx: ['sfx_beep'] }, { text: '첫째.' }]);
  });

  it('a cue before a choice block goes on the line that carries the choices, adding to its own', () => {
    const p = parse('[효과음: sfx_a]\n질문?\n[효과음: sfx_q]\n[음악: bgm_q]\n> **선택지**\n> 1. 가\n> 2. 나\n끝.');
    expect(p.lines[0]).toMatchObject({ text: '질문?', sfx: ['sfx_a', 'sfx_q'], music: 'bgm_q' });
    expect(p.lines[1]).toEqual({ text: '끝.' });
  });

  it('a cue before a scene end that closes one line goes on that line', () => {
    expect(parse('첫째.\n[효과음: sfx_end]\n[장면 끝]').lines).toEqual([{ text: '첫째.', end: true, sfx: ['sfx_end'] }]);
    const p = parse(`${CHOICE}\n**(1 선택)**\n일\n[음악: 끄기]\n[장면 끝]\n**(2 선택)**\n이\n**(합류)**\n끝.`);
    expect(p.lines[1]).toEqual({ text: '일', end: true, music: '' });
    // after a (합류) that only one path reached (the other ended before it): that path's end line
    const one = parse(`${CHOICE}\n**(1 선택)**\n일\n[장면 끝]\n**(2 선택)**\n이\n**(합류)**\n[효과음: sfx_x]\n[장면 끝]`);
    expect(one.lines.slice(1)).toEqual([{ text: '일', end: true }, { text: '이', end: true, sfx: ['sfx_x'] }]);
    // the same when the path that reached it is not the last one written
    const first = parse(`${CHOICE}\n**(1 선택)**\n일\n**(2 선택)**\n이\n[장면 끝]\n**(합류)**\n[효과음: sfx_x]\n[장면 끝]`);
    expect(first.lines.slice(1)).toEqual([{ text: '일', end: true, sfx: ['sfx_x'] }, { text: '이', end: true }]);
  });

  it('a cue after (N 선택) or (합류) goes on the first line of that path', () => {
    const p = parse(`${CHOICE}\n**(1 선택)**\n[효과음: sfx_one]\n일\n**(2 선택)**\n이\n**(합류)**\n[음악: bgm_join]\n끝.`);
    expect(p.lines.map((l) => [l.text, l.sfx, l.music])).toEqual([
      ['질문?', undefined, undefined], ['일', ['sfx_one'], undefined], ['이', undefined, undefined], ['끝.', undefined, 'bgm_join'],
    ]);
  });

  it('a cue with no line of its path to go on is dropped, never an error', () => {
    // before (N 선택) and (합류): the line before is another path's
    let p = parse(`${CHOICE}\n[효과음: sfx_a]\n**(1 선택)**\n일\n[효과음: sfx_b]\n**(2 선택)**\n이\n[음악: bgm_c]\n**(합류)**\n끝.`);
    expect(p.lines.some((l) => l.sfx || l.music !== undefined)).toBe(false);
    // before a scene end where several paths end at once
    p = parse(`${CHOICE}\n**(1 선택)**\n일\n**(2 선택)**\n이\n**(합류)**\n[효과음: sfx_j]\n[장면 끝]`);
    expect(p.lines).toEqual([{ text: '질문?', choice: [{ text: '가', goto: 1 }, { text: '나', goto: 2 }] }, { text: '일', end: true }, { text: '이', end: true }]);
    // after the scene end, and at the end of a script with no line after it
    expect(parse('첫째.\n[장면 끝]\n[효과음: sfx_after]\n[음악: bgm_after]').lines).toEqual([{ text: '첫째.', end: true }]);
    expect(parse('첫째.\n[효과음: sfx_tail]').lines).toEqual([{ text: '첫째.' }]);
  });

  it('a cue at the end of a script is not carried into the next script of the file', () => {
    const both = parseScriptsMd(md('첫째.\n[효과음: sfx_tail]') + '\n---\n\n## 「둘」 (`u`)\n\n둘째.\n', { file: 'x.md', cast: CAST });
    expect(both.map((s) => s.lines)).toEqual([[{ text: '첫째.' }], [{ text: '둘째.' }]]);
  });

  it('[화면: 흔들림] and [화면: 번쩍] are screen effects of the next line, not captions', () => {
    expect(parse('[화면: 흔들림]\n첫째.').lines).toEqual([{ text: '첫째.', screen: ['shake'] }]);
    expect(parse('[화면: 번쩍]\n[화면: 흔들림]\n[화면: 번쩍]\n[연출: 쿵]\n첫째.').lines).toEqual([{ text: '첫째.', screen: ['flash', 'shake'], direction: '쿵' }]);
  });

  it('[화면: …] with any other words is still a caption', () => {
    expect(parse('[화면: 어두워짐]\n첫째.').lines).toEqual([{ text: '첫째.', direction: '화면: 어두워짐' }]);
    expect(parse('[화면: 흔들림 크게]\n첫째.').lines).toEqual([{ text: '첫째.', direction: '화면: 흔들림 크게' }]);
    // the names every object has are no screen effect either
    for (const word of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(parse(`[화면: ${word}]\n첫째.`).lines).toEqual([{ text: '첫째.', direction: `화면: ${word}` }]);
    }
  });

  it('[화면: 흔들림] keeps the place rules of a caption, so no script is read more strictly', () => {
    expect(err(`${CHOICE}\n[화면: 흔들림]\n**(1 선택)**\n일\n**(2 선택)**\n이\n**(합류)**\n끝.`)).toMatch(/지시문이 다음 줄 없이 \(1 선택\) 앞에 있음/);
    expect(err('첫째.\n[화면: 번쩍]')).toMatch(/a directive with no line after it/);
    expect(err('첫째.\n[화면: 흔들림]\n[장면 끝]')).toMatch(/the scene end with no line before it/);
  });
});

describe('the title a scene shows (critique 47)', () => {
  it('is the 「」 of the header heading, or the heading of a further script', () => {
    expect(world.shown).toBe('세계 소개');
    expect(intro.shown).toBe('발령');
    const both = parseScriptsMd(read('ch1-03-mujin-draft.md'), { file: 'ch1-03-mujin-draft.md', cast: CAST });
    expect(both.map((s) => [s.id, s.shown])).toEqual([['ch1_mujin', '수상한 지원자'], ['ch1_mujin_join', '늑대의 체온']]);
  });

  it('is absent when the header heading has no 「」, so a working title is never shown', () => {
    const plain = '# 챕터 9 장면 1 대본 초안\n\n- 스크립트 ID: `y`\n\n---\n\n첫째.\n\n---\n\n## 「둘째 마당」 (`z`)\n\n둘째.\n';
    expect(parseScriptsMd(plain, { file: 'y.md', cast: CAST }).map((s) => s.shown)).toEqual([undefined, '둘째 마당']);
  });
});

describe('notes after the scene end', () => {
  it('a memo after [장면 끝] is no "text after the scene end line"', () => {
    expect(parse('첫째.\n[장면 끝]\n[메모: 다음 장면에서 이어 받기]\n[효과음: ]').lines).toEqual([{ text: '첫째.', end: true }]);
    expect(err('첫째.\n[장면 끝]\n둘째.')).toMatch(/text after the scene end line/);
  });
});
