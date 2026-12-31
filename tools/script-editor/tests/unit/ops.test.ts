import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Choice, Item, ScriptDoc } from '../../src/core/model';
import { addOption, allIds, appendToBranch, blank, duplicate, find, insertAfter, insertIntoBranch, insertNear, lastInList, lastSpeakerBefore, move, ownerOf, reachesJoin, remove, removeMany, removeOption, unmakeBranch, update } from '../../src/core/ops';
import { parse } from '../../src/core/parse';
import { serialize } from '../../src/core/serialize';
import { parseScriptsMd } from '../../src/vendor/game/scriptMd';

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

describe('ops for deleting rows and writing after a choice (spec 2026-12-31-script-editor-polish §3-4)', () => {
  const md = (body: string) => parse(`# 시험\n\n- 스크립트 ID: \`t\`\n\n---\n\n${body}\n`);
  const branchDoc = () => md('**태호:** 앞.\n🅄 생각.\n"제 말."\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n**이준:** 하나.\n> **선택지**\n> 1. 다\n> 2. 라\n\n**(1 선택)**\n안쪽.\n\n**(합류)**\n밖.\n\n**(2 선택)**\n둘.\n\n**(합류)**\n끝.');

  it('removeMany takes several rows away in one doc, skipping rows already gone with their choice', () => {
    const doc = branchDoc();
    const items = doc.scripts[0].items;
    const c = items.find((i): i is Choice => i.kind === 'choice')!;
    const inner = c.options[0].branch![0];
    const out = removeMany(doc, [items[0].id, c.id, inner.id, 'nope']);
    expect(texts(out.scripts[0].items)).toEqual(['🅄 생각.', '제 말.', '끝.']);
  });

  it('ownerOf names the choice and option whose branch holds a line directly', () => {
    const doc = branchDoc();
    const c = doc.scripts[0].items.find((i): i is Choice => i.kind === 'choice')!;
    const b1 = c.options[0].branch!;
    const innerChoice = b1.find((i): i is Choice => i.kind === 'choice')!;
    expect(ownerOf(doc, b1[0].id)).toEqual({ choice: c, option: 0 });
    expect(ownerOf(doc, innerChoice.options[0].branch![0].id)).toEqual({ choice: innerChoice, option: 0 });
    expect(ownerOf(doc, c.options[1].branch![0].id)?.option).toBe(1);
    expect(ownerOf(doc, doc.scripts[0].items[0].id)).toBeNull();
  });

  it('appendToBranch puts a line last in a branch, or first in an empty one', () => {
    const doc = branchDoc();
    const c = doc.scripts[0].items.find((i): i is Choice => i.kind === 'choice')!;
    const line = { ...blank('narration'), text: '새 줄' } as Item;
    const out = appendToBranch(doc, c.options[1].id, line);
    expect(texts(choices(out)[0].options[1].branch)).toEqual(['둘.', '새 줄']);
    const fresh = insertAfter(doc, 0, null, blank('choice'));
    const nc = choices(fresh)[1];
    expect(texts(choices(appendToBranch(fresh, nc.options[1].id, line))[1].options[1].branch)).toEqual(['새 줄']);
  });

  it('appendToBranch keeps a branch ending last: the line goes before its end marker or its ending choice', () => {
    const doc = parse('> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n**태호:** 하나.\n[장면 끝]\n\n**(2 선택)**\n[장면 끝]\n');
    const c = choices(doc)[0];
    const line = { ...blank('narration'), text: '새 줄' } as Item;
    expect(texts(choices(appendToBranch(doc, c.options[0].id, line))[0].options[0].branch)).toEqual(['하나.', '새 줄', '장면 끝']);
    expect(texts(choices(appendToBranch(doc, c.options[1].id, line))[0].options[1].branch)).toEqual(['새 줄', '장면 끝']);
    const out = serialize(appendToBranch(doc, c.options[0].id, line));
    expect(out).toContain('**태호:** 하나.\n\n새 줄\n[장면 끝]');
    // the notes the game passes over after an end ([메모], [효과음], [음악]) stay after it
    const noted = parse('> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n**태호:** 하나.\n[장면 끝]\n[메모: 다음 화로]\n\n**(2 선택)**\n둘.\n');
    const nc = choices(noted)[0];
    expect(texts(choices(appendToBranch(noted, nc.options[0].id, line))[0].options[0].branch)).toEqual(['하나.', '새 줄', '장면 끝', '다음 화로']);
  });

  it('appendToBranch counts an inner choice whose paths all end as an ending, with or without its (합류) and notes', () => {
    const head = '- 스크립트 ID: `t`\n---\n';
    const inner = (note: string) => `${head}시작.\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n하나.\n\n**(2 선택)**\n둘.\n\n> **선택지**\n> 1. 다\n> 2. 라\n\n**(1 선택)**\n셋.\n[장면 끝]\n${note}\n**(2 선택)**\n넷.\n[장면 끝]\n\n**(합류)**\n\n**(합류)**\n다음 줄.\n[장면 끝]\n`;
    for (const md0 of [inner(''), inner('[메모: 다음 화]\n')]) {
      expect(() => parseScriptsMd(md0, { file: 't.md', cast: {} })).not.toThrow();
      const doc = parse(md0);
      const outer = choices(doc)[0];
      const line = { ...blank('narration'), text: '새 줄' } as Item;
      const out = appendToBranch(doc, outer.options[1].id, line);
      expect(texts(choices(out)[0].options[1].branch)).toEqual(['둘.', '새 줄', 'choice']);
      expect(() => parseScriptsMd(serialize(out), { file: 't.md', cast: {} })).not.toThrow();
    }
  });

  it('reachesJoin is false when every branch has ended, so no line goes under its (합류)', () => {
    const ended = parse('> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n하나.\n[장면 끝]\n\n**(2 선택)**\n둘.\n[장면 끝]\n[효과음: sfx_door]\n\n**(합류)**\n');
    expect(reachesJoin(choices(ended)[0])).toBe(false);
    const open = parse('> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n하나.\n[장면 끝]\n\n**(2 선택)**\n둘.\n\n**(합류)**\n');
    expect(reachesJoin(choices(open)[0])).toBe(true);
    expect(reachesJoin(blank('choice') as Choice)).toBe(true);
  });

  it('remove with closeUp gives the next line back the gap it had before a new line went in', () => {
    const base = md('하나.\n둘.');
    const [a, b] = base.scripts[0].items;
    const fresh = { ...blank('narration'), text: '' } as Item;
    const withNew = insertAfter(base, 0, a.id, fresh);
    expect(serialize(remove(withNew, fresh.id, true))).toBe(serialize(base));
    // a plain remove still gives the next line the removed line's gap
    expect(find(remove(withNew, fresh.id), b.id)!.list[1].gap).toBe(1);
    // two blank lines before the next line stay two
    const wide = md('하나.\n\n\n둘.');
    const fresh2 = { ...blank('narration'), text: '' } as Item;
    expect(serialize(remove(insertAfter(wide, 0, wide.scripts[0].items[0].id, fresh2), fresh2.id, true))).toBe(serialize(wide));
    // a new first line of a branch leaves the old first line's gap alone, so taking it out gives the file back
    const branched = md('앞.\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n가 줄.\n**(2 선택)**\n나 줄.\n\n**(합류)**\n끝.');
    const opt = choices(branched)[0].options[0];
    const first = { ...blank('narration'), text: '' } as Item;
    const into = insertIntoBranch(branched, opt.id, first);
    expect(find(into, opt.branch![0].id)!.list[1].gap).toBe(0);
    expect(serialize(remove(into, first.id, true))).toBe(serialize(branched));
  });

  it('unmakeBranch takes away a branch section a new line made, and only that', () => {
    const base = md('앞.\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n가 줄.\n\n**(합류)**\n끝.');
    const [, two] = choices(base)[0].options;
    const line = { ...blank('narration'), text: '' } as Item;
    const made = appendToBranch(base, two.id, line);
    expect(choices(made)[0].options[1].branch).toHaveLength(1);
    const gone = unmakeBranch(remove(made, line.id, true), two.id, base);
    expect(serialize(gone)).toBe(serialize(base));
    // a branch that was there before, empty, stays
    const empty = md('앞.\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n\n**(2 선택)**\n\n**(합류)**\n끝.');
    const o2 = choices(empty)[0].options[1];
    const line2 = { ...blank('narration'), text: '' } as Item;
    const kept = unmakeBranch(remove(appendToBranch(empty, o2.id, line2), line2.id, true), o2.id, empty);
    expect(choices(kept)[0].options[1].branch).toEqual([]);
    // a branch with a line in it stays
    expect(choices(unmakeBranch(made, two.id, base))[0].options[1].branch).toHaveLength(1);
  });

  it('allIds lists every row, branch rows included', () => {
    const doc = ch1();
    const inBranch = choices(doc)[0].options[1].branch![0];
    expect(allIds(doc)).toContain(inBranch.id);
    expect(allIds(doc)).toContain(doc.scripts[0].items[0].id);
  });

  it('insertNear never puts a line after a scene end', () => {
    const line = () => ({ ...blank('narration'), text: '새 줄.' } as Item);
    const body = (doc: ScriptDoc) => serialize(doc).split('---\n\n')[1];
    const game = (doc: ScriptDoc) => parseScriptsMd(serialize(doc), { file: 't.md', cast: {} });
    // no anchor: before the script's [장면 끝], and the notes after it stay after it
    const ends = md('하나.\n[장면 끝]\n[메모: 끝난 뒤]');
    expect(body(insertNear(ends, 0, null, line()))).toBe('하나.\n\n새 줄.\n[장면 끝]\n[메모: 끝난 뒤]\n');
    expect(() => game(insertNear(ends, 0, null, line()))).not.toThrow();
    expect(() => game(insertAfter(ends, 0, null, line()))).toThrow(/scene end/);
    // the anchor on the end marker, or on a note after it: the same place
    const [, end, memo] = ends.scripts[0].items;
    expect(body(insertNear(ends, 0, end.id, line()))).toBe(body(insertNear(ends, 0, null, line())));
    expect(body(insertNear(ends, 0, memo.id, line()))).toBe(body(insertNear(ends, 0, null, line())));
    // a script that ends in a choice whose paths all end: the end of the last branch
    const forks = md('앞.\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n하나.\n[장면 끝]\n\n**(2 선택)**\n둘.\n[장면 끝]');
    const viaNull = insertNear(forks, 0, null, line());
    expect(body(viaNull)).toContain('**(2 선택)**\n둘.\n\n새 줄.\n[장면 끝]');
    expect(() => game(viaNull)).not.toThrow();
    expect(() => game(insertAfter(forks, 0, null, line()))).toThrow(/scene end/);
    expect(body(insertNear(forks, 0, choices(forks)[0].id, line()))).toBe(body(viaNull));
    // an ordinary anchor, and an open end: just after it
    const open = md('하나.\n둘.');
    expect(body(insertNear(open, 0, open.scripts[0].items[0].id, line()))).toBe('하나.\n\n새 줄.\n둘.\n');
    expect(body(insertNear(open, 0, null, line()))).toBe('하나.\n둘.\n\n새 줄.\n');
  });

  it('insertNear puts a line before the --- that closes a script when another follows it in the file', () => {
    const line = () => ({ ...blank('narration'), text: '새 줄.' } as Item);
    const game = (doc: ScriptDoc) => parseScriptsMd(serialize(doc), { file: 't.md', cast: {} });
    const two = parse('# 둘\n\n- 스크립트 ID: `t_a`\n\n---\n\n하나.\n\n[장면 끝]\n\n---\n\n## 둘 (`t_b`)\n\n둘.\n[장면 끝]\n');
    expect(() => game(two)).not.toThrow();
    const endOf = (d: ScriptDoc) => d.scripts[0].items.find(i => i.kind === 'flow')!.id;
    for (const at of [null, endOf(two)]) {
      const out = insertNear(two, 0, at, line());
      expect(() => game(out)).not.toThrow();
      const md = serialize(out);
      expect(md.indexOf('새 줄.')).toBeLessThan(md.indexOf('[장면 끝]'));
    }
    // with no scene end (a pool of lines): before the --- too
    const pool = parse('# 줄\n\n- 스크립트 ID: `t_a`\n\n---\n\n하나.\n\n---\n\n## 둘 (`t_b`)\n\n둘.\n');
    const md = serialize(insertNear(pool, 0, null, line()));
    expect(md.indexOf('새 줄.')).toBeLessThan(md.indexOf('---\n\n## 둘'));
    expect(md.indexOf('하나.')).toBeLessThan(md.indexOf('새 줄.'));
    // the last script of the file is as before
    const last = serialize(insertNear(two, 1, null, line()));
    expect(last.trimEnd().endsWith('새 줄.\n[장면 끝]')).toBe(true);
    // a script that ends in a choice with no (합류): the --- is read into its last branch, and a line
    // put at the end of that branch goes before it
    const open = parse('# 둘\n\n- 스크립트 ID: `t_a`\n\n---\n\n앞.\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n하나.\n[장면 끝]\n\n**(2 선택)**\n둘.\n\n---\n\n## 둘 (`t_b`)\n\n셋.\n[장면 끝]\n');
    const c = choices(open)[0];
    for (const out of [appendToBranch(open, c.options[1].id, line()), insertNear(open, 0, null, line())]) {
      const text = serialize(out);
      expect(text.indexOf('둘.')).toBeLessThan(text.indexOf('새 줄.'));
      expect(text.indexOf('새 줄.')).toBeLessThan(text.indexOf('---\n\n## 둘'));
    }
  });

  it('lastInList passes over blank lines and the --- that closes a script', () => {
    const two = parse('# 둘\n\n- 스크립트 ID: `t_a`\n\n---\n\n하나.\n둘.\n\n---\n\n## 둘 (`t_b`)\n\n셋.\n');
    const items = two.scripts[0].items;
    expect(lastInList(items, 1)).toBe(true);
    expect(lastInList(items, 0)).toBe(false);
    expect(lastInList(two.scripts[1].items, two.scripts[1].items.length - 1)).toBe(true);
  });

  it('lastSpeakerBefore passes over 🅄 lines and narration, and goes up out of branches', () => {
    const doc = branchDoc();
    const c = doc.scripts[0].items.find((i): i is Choice => i.kind === 'choice')!;
    expect(lastSpeakerBefore(doc, c.id)).toBe('태호');
    const innerChoice = c.options[0].branch!.find((i): i is Choice => i.kind === 'choice')!;
    expect(lastSpeakerBefore(doc, innerChoice.id)).toBe('이준');
    expect(lastSpeakerBefore(doc, innerChoice.options[0].branch![0].id)).toBe('이준');
    expect(lastSpeakerBefore(doc, c.options[1].branch![0].id)).toBe('태호');
    // nobody spoke above (narration and 🅄 lines are not speakers): the reaction line is narration
    const solo = md('지문.\n"말."\n**태호:** 뒤에.');
    expect(lastSpeakerBefore(solo, solo.scripts[0].items[1].id)).toBeNull();
    expect(lastSpeakerBefore(solo, solo.scripts[0].items[2].id)).toBeNull();
  });

  it('lastSpeakerBefore looks into the branches of an earlier choice that lead on to the line', () => {
    const ask = (one: string, two: string) => md(`**태호:** 묻는다.\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n${one}\n\n**(2 선택)**\n${two}\n\n**(합류)**\n지문.\n> **선택지**\n> 1. 다\n> 2. 라\n\n뒤.`);
    const second = (d: ReturnType<typeof md>) => d.scripts[0].items.filter((i): i is Choice => i.kind === 'choice')[1];
    // every path to the second choice ends with 이준 speaking
    const both = ask('**이준:** 하나.', '**이준:** 둘.');
    expect(lastSpeakerBefore(both, second(both).id)).toBe('이준');
    // the branch shown last, right above, when they differ
    const differ = ask('**이준:** 하나.', '**무진:** 둘.');
    expect(lastSpeakerBefore(differ, second(differ).id)).toBe('무진');
    // a branch that ended leads nowhere, and a branch with no speech passes on to the lines above
    const ended = ask('**무진:** 끝.\n[장면 끝]', '지문만.');
    expect(lastSpeakerBefore(ended, second(ended).id)).toBe('태호');
    const someEnd = ask('**이준:** 하나.', '**무진:** 끝.\n[장면 끝]');
    expect(lastSpeakerBefore(someEnd, second(someEnd).id)).toBe('이준');
    // the branch shown last has no speech: on above the choice, not into the branch before it
    const quiet = ask('**이준:** 하나.', '지문만.');
    expect(lastSpeakerBefore(quiet, second(quiet).id)).toBe('태호');
  });
});
