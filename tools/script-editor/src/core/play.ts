// The preview's reading cursor (spec §4 "미리보기"). Walks the document model directly, so a
// branch's end continues after its choice (the join) without copying anything.
import { parseEffects } from './game';
import type { Item, Script } from './model';

/** One list being read: a script's items or a branch, and the index in it. */
export type Frame = { items: Item[]; i: number };

/** Where the preview is. Immutable: next() returns a new cursor, so the screen can keep a history for "back". */
export type Cursor = {
  stack: Frame[];
  /** Affection changes picked so far, by the name used in the script. */
  affection: Record<string, number>;
  /** Description of the current background (`[배경: …]`), null before any. */
  bg: string | null;
  /** A `[연출: …]`-style direction just before the current line, shown with it only. */
  note: string | null;
  done: boolean;
};

const visible = (it: Item) => it.kind === 'speech' || it.kind === 'player' || it.kind === 'narration' || it.kind === 'choice'
  || (it.kind === 'direction' && it.tag === '시스템');

/** Moves forward over lists that ran out and over lines the preview does not stop on. */
function settle(c: Cursor): Cursor {
  const stack = c.stack.map(f => ({ ...f }));
  let { bg, note } = c;
  for (;;) {
    const top = stack[stack.length - 1];
    if (!top) return { ...c, stack, bg, note, done: true };
    if (top.i >= top.items.length) {
      stack.pop();
      const parent = stack[stack.length - 1];
      if (parent) parent.i += 1;
      continue;
    }
    const it = top.items[top.i];
    if (visible(it)) return { ...c, stack, bg, note };
    if (it.kind === 'flow') return { ...c, stack, bg, note, done: true };
    if (it.kind === 'direction') {
      if (it.tag === '배경') bg = it.text;
      else note = `${it.tag}: ${it.text}`;
    }
    top.i += 1;
  }
}

function pathTo(items: Item[], id: string): Frame[] | null {
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.id === id) return [{ items, i }];
    if (it.kind !== 'choice') continue;
    for (const o of it.options) {
      const inner = o.branch && pathTo(o.branch, id);
      if (inner) return [{ items, i }, ...inner];
    }
  }
  return null;
}

/** A cursor on the first line to show, or on `fromItemId` (and its branch) when given. */
export function start(script: Script, fromItemId?: string): Cursor {
  const stack = (fromItemId && pathTo(script.items, fromItemId)) || [{ items: script.items, i: 0 }];
  return settle({ stack, affection: {}, bg: null, note: null, done: false });
}

/** The item to show, or null at the end. */
export function view(c: Cursor): Item | null {
  if (c.done) return null;
  const top = c.stack[c.stack.length - 1];
  return top?.items[top.i] ?? null;
}

/** The next cursor. On a choice, `choose` is the option index (its affection counts, its branch is entered). */
export function next(c: Cursor, choose?: number): Cursor {
  const cur = view(c);
  if (!cur) return c;
  const stack = c.stack.map(f => ({ ...f }));
  const top = stack[stack.length - 1];
  let affection = c.affection;
  if (cur.kind === 'choice') {
    const o = cur.options[choose ?? 0];
    affection = { ...affection };
    for (const a of parseEffects(o.effects).affection) affection[a.name] = (affection[a.name] ?? 0) + a.delta;
    if (o.branch && o.branch.length) stack.push({ items: o.branch, i: 0 });
    else top.i += 1;
  } else {
    top.i += 1;
  }
  return settle({ ...c, stack, affection, note: null });
}
