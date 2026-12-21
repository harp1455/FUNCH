// GPT review round 2 (2026-12-21): lines the game reads one way must read the same way in the
// editor (preview paths, game check), and come back exactly as written.
import { describe, expect, it } from 'vitest';
import { checkForGame } from '../../src/core/gameCheck';
import type { Choice, Item, ScriptDoc } from '../../src/core/model';
import * as ops from '../../src/core/ops';
import { parse } from '../../src/core/parse';
import { next, start, view } from '../../src/core/play';
import { serialize } from '../../src/core/serialize';
import { DEFAULT_SETTINGS } from '../../src/core/settings';
import { parseScriptsMd } from '../../src/vendor/game/scriptMd';
import { readPath } from './support/paths';

const md = (body: string) => `- 스크립트 ID: \`t\`\n---\n${body}\n`;

/** The lines the preview shows when it picks `picks` in turn (choices themselves left out). */
function previewPath(doc: ScriptDoc, picks: number[]): string[] {
  const out: string[] = [];
  let c = start(doc.scripts[0]);
  for (let guard = 0; guard < 1000 && !c.done; guard++) {
    const it = view(c);
    if (it?.kind === 'choice') { c = next(c, picks.shift() ?? 0); continue; }
    if (it && 'text' in it) out.push(it.text.trim());
    c = next(c);
  }
  return out;
}

/** The lines the game shows for the same picks (the line a choice hangs on included, as in preview). */
const gamePath = (text: string, picks: number[]) => readPath(parseScriptsMd(text, { file: 't.md', cast: {} })[0].lines, picks);

const firstChoice = (d: ScriptDoc): Choice => d.scripts[0].items.find((i): i is Choice => i.kind === 'choice')!;

describe('branch markers the game takes (review M-08)', () => {
  const variants = {
    'no space': '**(2선택)**',
    'two spaces after': '**(2 선택)**  ',
    'spaces before': '  **(2 선택)**',
  };
  for (const [name, marker] of Object.entries(variants)) {
    it(`reads ${name} as the marker of option 2, as the game does`, () => {
      const text = md(`시작\n> **선택지**\n> 1. 가\n> 2. 나\n**(1 선택)**\n첫째\n${marker}\n둘째\n**(합류)**\n끝`);
      const doc = parse(text);
      expect(checkForGame(doc, DEFAULT_SETTINGS).ok).toBe(true);
      expect(gamePath(text, [0])).toEqual(['시작', '첫째', '끝']);
      expect(previewPath(doc, [0])).toEqual(['시작', '첫째', '끝']);
      expect(gamePath(text, [1])).toEqual(['시작', '둘째', '끝']);
      expect(previewPath(doc, [1])).toEqual(['시작', '둘째', '끝']);
      expect(serialize(doc)).toBe(text);
    });
  }

  it('reads a join and a choice head with stray spaces, and an end line with spaces after it', () => {
    const text = md('시작\n  > **선택지**\n> 1. 가\n> 2. 나\n**(1 선택)**\n첫째\n[장면 끝]  \n**(2 선택)**\n둘째\n **(합류)** \n끝');
    const doc = parse(text);
    expect(checkForGame(doc, DEFAULT_SETTINGS).ok).toBe(true);
    expect(firstChoice(doc).join).toBe(true);
    expect(previewPath(doc, [0])).toEqual(gamePath(text, [0]));
    expect(previewPath(doc, [1])).toEqual(gamePath(text, [1]));
    expect(serialize(doc)).toBe(text);
  });

  it('reads a speaker line with no space after the name as a speaker line', () => {
    const text = md('**태호:**왔어?\n**이준:**   응.');
    const items = parse(text).scripts[0].items;
    expect(items.map(i => (i.kind === 'speech' ? `${i.speaker}|${i.text}` : i.kind))).toEqual(['태호|왔어?', '이준|응.']);
    expect(serialize(parse(text))).toBe(text);
  });

  it('keeps a line of only spaces (blank to the game) as it is', () => {
    const text = md('첫 줄\n   \n둘째 줄');
    const doc = parse(text);
    expect(doc.scripts[0].items.map(i => i.kind)).toEqual(['narration', 'memo', 'narration']);
    expect(previewPath(doc, [])).toEqual(['첫 줄', '둘째 줄']);
    expect(serialize(doc)).toBe(text);
  });
});

describe('the choice limit counts what the game reads (review M-09)', () => {
  it('stops on a fourth option written ">4." with no space', () => {
    const text = md('시작\n> **선택지**\n> 1. 가\n> 2. 나\n> 3. 다\n>4. 라\n끝');
    const doc = parse(text);
    const c = firstChoice(doc);
    expect(c.options.map(o => o.text)).toEqual(['가', '나', '다', '라']);
    const r = checkForGame(doc, DEFAULT_SETTINGS);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toMatch(/3개까지.*4개/);
    expect(r.at?.itemId).toBe(c.id);
    expect(r.line).toBe(4);
    expect(serialize(doc)).toBe(text);
  });

  it('points at the right choice when an earlier one is fine', () => {
    const text = md('하나\n> **선택지**\n> 1. 가\n> 2. 나\n둘\n> **선택지 B**\n> 1. 가\n> 2. 나\n> 3. 다\n>  4. 라\n셋');
    const doc = parse(text);
    const r = checkForGame(doc, DEFAULT_SETTINGS);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const second = doc.scripts[0].items.filter((i): i is Choice => i.kind === 'choice')[1];
    expect(r.at?.itemId).toBe(second.id);
    expect(r.text).toBe('> **선택지 B**');
  });
});

describe('numbers written with a leading zero (review M-10)', () => {
  const text = md('시작\n> **선택지**\n> 01. 가\n> 2. 나\n**(01 선택)**\n첫째\n**(2 선택)**\n둘째\n**(합류)**\n끝');

  it('come back as written', () => {
    expect(serialize(parse(text))).toBe(text);
    expect(previewPath(parse(text), [0])).toEqual(gamePath(text, [0]));
  });

  it('are written anew once the option changes or moves', () => {
    const doc = parse(text);
    const [o1, o2] = firstChoice(doc).options;
    const edited = serialize(ops.updateOption(doc, o1.id, { text: '가가' }));
    expect(edited).toContain('> 1. 가가\n');
    expect(edited).toContain('**(01 선택)**'); // the marker still says option 1
    const moved = serialize(ops.removeOption(doc, o1.id));
    expect(moved).toContain('> 1. 나\n');
    expect(moved).toContain('**(1 선택)**\n둘째');
    expect(moved).not.toContain('01');
    expect(o2.raw).toBeUndefined();
  });
});

describe('edited lines', () => {
  it('keep the spaces around them and drop an old spelling that no longer fits', () => {
    const doc = parse(md('  지문  \n시작\n> **선택지**\n>1. 가\n**(1선택)**\n첫째\n**(합류)**\n끝'));
    const narr = doc.scripts[0].items[0] as Item & { kind: 'narration' };
    const out = serialize(ops.update(doc, narr.id, { text: '고친 지문' } as Partial<Item>));
    expect(out.split('\n')[2]).toBe('  고친 지문  ');
    const c = firstChoice(doc);
    const added = serialize(ops.addOption(doc, c.id));
    expect(added).toContain('>1. 가\n'); // still option 1
    expect(added).toContain('> 2. \n');
  });
});
