import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Choice, Item } from '../../src/core/model';
import { parse } from '../../src/core/parse';
import { serialize } from '../../src/core/serialize';

const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}.md`, import.meta.url), 'utf8');
const choices = (items: Item[]) => items.filter((i): i is Choice => i.kind === 'choice');

describe('round trip', () => {
  for (const name of ['ch1-01', 'ch1-02', 'ch1-04']) {
    it(`roundtrip: ${name}`, () => {
      const md = fixture(name);
      expect(serialize(parse(md))).toBe(md);
    });
  }

  it('odd lines are kept', () => {
    const md = [
      '# 시험',
      '',
      '---',
      '',
      '"짝 안 맞음',
      '[이상한]]',
      '> 그냥 인용',
      '1. 번호만',
      '**굵게만**',
      '',
      '| 표 | 줄 |',
      '',
    ].join('\n');
    const doc = parse(md);
    expect(serialize(doc)).toBe(md);
    const kinds = doc.scripts[0].items.map(i => i.kind);
    expect(kinds).toEqual(['narration', 'flow', 'memo', 'narration', 'memo', 'memo']);
  });

  it('crlf input keeps every line', () => {
    const md = fixture('ch1-01');
    const doc = parse(md.replace(/\n/g, '\r\n'));
    expect(serialize(doc)).toBe(md);
  });

  it('a file without a trailing newline stays that way', () => {
    const md = '# 시험\n\n---\n\n지문 하나';
    expect(serialize(parse(md))).toBe(md);
  });
});

describe('structure', () => {
  it('reads ch1-01', () => {
    const doc = parse(fixture('ch1-01'));
    expect(doc.title).toBe('챕터 1 · 장면 1 「발령」 대본 초안');
    expect(doc.scripts).toHaveLength(1);
    const s = doc.scripts[0];
    expect(s.scriptId).toBe('ch1_intro');
    const cs = choices(s.items);
    expect(cs).toHaveLength(2);
    expect(cs.every(c => c.join)).toBe(true);
    expect(cs[0].options.map(o => o.text)).toEqual(['"신입에게 팀을 맡기는 게 원래 그런가요?"', '"맡겨만 주십시오!"']);
    expect(cs[1].options[0].effects).toBe('이준 호감도 +1');
    expect(cs[1].options[1].text).toBe('(말없이 태호 뒤로 숨는다)');
    expect(cs[0].options[0].branch?.map(i => i.kind)).toEqual(['speech', 'speech']);
    const first = s.items[0];
    expect(first).toMatchObject({ kind: 'direction', tag: '배경', text: '낡은 3층 건물 앞, 낮' });
    const player = s.items.find(i => i.kind === 'player');
    expect(player).toMatchObject({ text: '오, 오늘 발령받은 담당관 {{user}}입니다!' });
    const speech = s.items.find(i => i.kind === 'speech');
    expect(speech).toMatchObject({ speaker: '오 지부장', text: '아, 왔어? 신입. 이름이… {{user}}. 그래, 맞네.' });
    expect(s.items.at(-1)).toMatchObject({ kind: 'flow', text: '장면 끝 → 장면 2 「첫 출동」' });
  });

  it('two scripts in one file', () => {
    const doc = parse(fixture('ch1-02'));
    expect(doc.scripts).toHaveLength(2);
    expect(doc.scripts[0].scriptId).toBe('ch1_dispatch');
    expect(doc.scripts[1].scriptId).toBe('ch1_dispatch_after');
    expect(doc.scripts[1].heading).toBe('## 토벌 후 마무리 (`ch1_dispatch_after`)');
    expect(choices(doc.scripts[0].items)[0].title).toBe('선택지 (튜토리얼: 어느 쪽을 골라도 진행)');
  });

  it('nested choice: markers attach to the innermost open choice', () => {
    const md = [
      '> **선택지**',
      '> 1. 가',
      '> 2. 나',
      '',
      '**(1 선택)**',
      '가 갈래',
      '',
      '> **선택지**',
      '> 1. 가가',
      '> 2. 가나',
      '',
      '**(2 선택)**',
      '가나 갈래',
      '',
      '**(합류)**',
      '가 갈래 끝',
      '',
      '**(2 선택)**',
      '나 갈래',
      '',
      '**(합류)**',
      '끝',
      '',
    ].join('\n');
    const doc = parse(md);
    expect(serialize(doc)).toBe(md);
    const outer = choices(doc.scripts[0].items)[0];
    const inner = choices(outer.options[0].branch!)[0];
    expect(inner.options[0].branch).toBeNull();
    expect(inner.options[1].branch?.map(i => (i as { text: string }).text)).toEqual(['가나 갈래']);
    expect(outer.options[0].branch?.at(-1)).toMatchObject({ text: '가 갈래 끝' });
    expect(outer.options[1].branch?.map(i => (i as { text: string }).text)).toEqual(['나 갈래']);
    expect(doc.scripts[0].items.at(-1)).toMatchObject({ text: '끝' });
  });

  it('a choice without branch markers leaves the following lines outside', () => {
    const md = '> **선택지**\n> 1. 가 → 태호 호감도 +1\n> 2. 나\n\n다음 줄\n';
    const doc = parse(md);
    const c = choices(doc.scripts[0].items)[0];
    expect(c.options.every(o => o.branch === null)).toBe(true);
    expect(doc.scripts[0].items.at(-1)).toMatchObject({ kind: 'narration', text: '다음 줄' });
    expect(serialize(doc)).toBe(md);
  });
});

describe('what the game reads differently (GPT review)', () => {
  const file = (body: string) => `- 스크립트 ID: \`t\`\n---\n${body}\n`;
  const top = (md: string) => parse(md).scripts[0].items;

  it('keeps option numbers written out of order, and branches follow the written number (M-01)', () => {
    const md = file('문\n> **선택지**\n> 2. 나\n> 1. 가\n**(1 선택)**\n가\n**(2 선택)**\n나\n**(합류)**\n끝');
    expect(serialize(parse(md))).toBe(md);
    const c = choices(top(md))[0];
    expect(c.options.map(o => [o.text, (o.branch?.[0] as { text: string }).text])).toEqual([['나', '나'], ['가', '가']]);
  });

  it('keeps branches written in another order than the options (M-01)', () => {
    const md = file('문\n> **선택지**\n> 1. 가\n> 2. 나\n**(2 선택)**\n나\n**(1 선택)**\n가\n**(합류)**\n끝');
    expect(serialize(parse(md))).toBe(md);
    expect(choices(top(md))[0].options.map(o => (o.branch?.[0] as { text: string }).text)).toEqual(['가', '나']);
  });

  it('a marker after an inner choice whose paths all ended belongs to the outer choice (M-02)', () => {
    const md = file('밖\n> **선택지**\n> 1. 가\n> 2. 나\n**(1 선택)**\n안\n> **선택지**\n> 1. 다\n**(1 선택)**\n다 끝\n[장면 끝]\n**(2 선택)**\n나 끝\n[장면 끝]');
    expect(serialize(parse(md))).toBe(md);
    const outer = choices(top(md))[0];
    expect(outer.options[1].branch?.map(i => (i as { text: string }).text)).toEqual(['나 끝', '장면 끝']);
  });

  it('reads [시스템:공지] and a full-width colon as directions, written back as they were (M-03)', () => {
    const md = file('앞\n[시스템:공지]\n[연출：번쩍]\n뒤');
    expect(serialize(parse(md))).toBe(md);
    expect(top(md).slice(1, 3)).toMatchObject([{ kind: 'direction', tag: '시스템', text: '공지' }, { kind: 'direction', tag: '연출', text: '번쩍' }]);
  });

  it('an arrow without spaces still splits off the effects, written back as it was (M-04)', () => {
    const md = file('문\n> **선택지**\n> 1. 가→태호 호감도 + 1\n끝');
    expect(serialize(parse(md))).toBe(md);
    expect(choices(top(md))[0].options[0]).toMatchObject({ text: '가', effects: '태호 호감도 + 1' });
  });

  it('only 장면 끝 and → lines are end markers; another bracket line is not', () => {
    const items = top(file('가\n[장면 끝 → 장면 2: 첫 출동]\n[연출 번쩍]'));
    expect(items.slice(1).map(i => i.kind)).toEqual(['flow', 'flow']);
    expect(top(file('가\n[→ 토벌 ①]'))[1].kind).toBe('flow');
  });
});

