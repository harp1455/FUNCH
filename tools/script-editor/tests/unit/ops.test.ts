import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Choice, Item, ScriptDoc } from '../../src/core/model';
import { addOption, blank, duplicate, find, insertAfter, insertIntoBranch, move, remove, removeOption, update } from '../../src/core/ops';
import { parse } from '../../src/core/parse';
import { serialize } from '../../src/core/serialize';

const ch1 = () => parse(readFileSync(new URL('../fixtures/ch1-01.md', import.meta.url), 'utf8'));
const choices = (doc: ScriptDoc) => doc.scripts[0].items.filter((i): i is Choice => i.kind === 'choice');
const texts = (items: Item[] | null) => (items ?? []).map(i => ('text' in i ? i.text : i.kind));
const shape = (doc: ScriptDoc) => choices(parse(serialize(doc))).map(c => [c.options.length, c.join, c.options.map(o => o.branch?.length ?? null)]);

describe('ops', () => {
  it('finds items inside branches', () => {
    const doc = ch1();
    const inBranch = choices(doc)[0].options[1].branch![0];
    const loc = find(doc, inBranch.id)!;
    expect(loc.list[loc.index]).toBe(inBranch);
    expect(find(doc, 'nope')).toBeNull();
  });

  it('ops keep branches intact', () => {
    const doc = ch1();
    const [c1] = choices(doc);
    const b1 = c1.options[0].branch!;
    const other = texts(c1.options[1].branch);

    const removed = remove(doc, b1[0].id);
    expect(texts(choices(removed)[0].options[0].branch)).toEqual(texts(b1.slice(1)));
    expect(texts(choices(removed)[0].options[1].branch)).toEqual(other);
    expect(shape(removed)[0]).toEqual([2, true, [1, 2]]);

    const moved = move(doc, b1[1].id, -1);
    expect(texts(choices(moved)[0].options[0].branch)).toEqual([texts(b1)[1], texts(b1)[0]]);

    const dup = duplicate(doc, b1[0].id);
    expect(texts(choices(dup)[0].options[0].branch)).toEqual([texts(b1)[0], texts(b1)[0], texts(b1)[1]]);

    const added = insertAfter(doc, 0, b1[0].id, { ...blank('narration'), text: '새 줄' } as Item);
    expect(texts(choices(added)[0].options[0].branch)[1]).toBe('새 줄');
    expect(shape(added)).toEqual([[2, true, [3, 2]], [2, true, [2, 2]]]);
    // the original is untouched (undo keeps old states)
    expect(texts(c1.options[0].branch)).toEqual(texts(b1));
  });

  it('removing a branch first line keeps the next line tight to the marker', () => {
    const doc = ch1();
    const b1 = choices(doc)[0].options[0].branch!;
    expect(serialize(remove(doc, b1[0].id))).toContain('**(1 선택)**\n**오 지부장:** 자네 하나야.');
  });

  it('move at edge is a no-op', () => {
    const doc = ch1();
    const first = doc.scripts[0].items[0];
    expect(move(doc, first.id, -1)).toBe(doc);
  });

  it('update patches one item', () => {
    const doc = ch1();
    const target = doc.scripts[0].items[1];
    const next = update(doc, target.id, { text: '바뀐 지문' } as Partial<Item>);
    expect(next.scripts[0].items[1]).toMatchObject({ text: '바뀐 지문', id: target.id });
    expect(doc.scripts[0].items[1]).toBe(target);
  });

  it('insertAfter null appends at the end of the script', () => {
    const doc = ch1();
    const next = insertAfter(doc, 0, null, { ...blank('narration'), text: '마지막' } as Item);
    expect(next.scripts[0].items.at(-1)).toMatchObject({ text: '마지막' });
  });

  it('insert into empty branch adds its marker and round-trips', () => {
    const md = '> **선택지**\n> 1. 가\n> 2. 나\n\n다음\n';
    const doc = parse(md);
    const c = doc.scripts[0].items[0] as Choice;
    const next = insertIntoBranch(doc, c.options[1].id, { ...blank('narration'), text: '나 갈래' } as Item);
    const out = serialize(next);
    expect(out).toContain('**(2 선택)**\n나 갈래');
    const again = parse(out).scripts[0].items[0] as Choice;
    expect(texts(again.options[1].branch)).toEqual(['나 갈래']);
  });

  it('blank choice has two options with empty branches and a join', () => {
    const c = blank('choice') as Choice;
    expect(c.options).toHaveLength(2);
    expect(c.options.every(o => Array.isArray(o.branch) && o.branch.length === 0)).toBe(true);
    expect(c.join).toBe(true);
    expect(c.gap).toBe(1);
  });
});

describe('replace and updateChoice', () => {
  it('replace swaps kind but keeps id and gap', async () => {
    const { replace, updateChoice } = await import('../../src/core/ops');
    const doc = ch1();
    const old = doc.scripts[0].items[1];
    const next = replace(doc, old.id, { ...blank('speech'), speaker: '태호', text: '바뀜' } as Item);
    expect(next.scripts[0].items[1]).toMatchObject({ id: old.id, gap: old.gap, kind: 'speech', speaker: '태호' });
    const c = choices(doc)[0];
    expect((updateChoice(doc, c.id, { join: false }).scripts[0].items.find(i => i.id === c.id) as Choice).join).toBe(false);
  });
});

describe('option numbers and branch order (review M-01)', () => {
  const md = '- 스크립트 ID: `t`\n---\n문\n> **선택지**\n> 2. 나\n> 1. 가\n> 3. 다\n**(3 선택)**\n다\n**(1 선택)**\n가\n**(합류)**\n끝\n';
  const choiceOf = (d: ReturnType<typeof parse>) => d.scripts[0].items[1] as Choice;

  it('adding an option numbers every option by position again', () => {
    const d = parse(md);
    const next = addOption(d, choiceOf(d).id);
    expect(serialize(next)).toContain('> 1. 나\n> 2. 가\n> 3. 다\n> 4. ');
  });

  it('removing an option keeps each branch with its option and the written branch order', () => {
    const d = parse(md);
    const next = removeOption(d, choiceOf(d).options[0].id);
    const out = serialize(next);
    expect(out).toContain('> 1. 가\n> 2. 다\n');
    expect(out).toContain('**(2 선택)**\n다\n**(1 선택)**\n가\n');
  });
});
