// The preview's reading cursor (spec §4 "미리보기"). Walks the document model directly, so a
// branch's end continues after its choice (the join) without copying anything.
import { parseEffects } from './game';
import { isEndMarker, type Item, type Script } from './model';
import { MUSIC_OFF, soundKey } from '../vendor/game/scriptMd';

/** One list being read: a script's items or a branch, and the index in it. */
export type Frame = { items: Item[]; i: number };

/** Where the preview is. Immutable: next() returns a new cursor, so the screen can keep a history for "back". */
export type Cursor = {
  stack: Frame[];
  /** Affection changes picked so far, by the name used in the script. */
  affection: Record<string, number>;
  /** Description of the current background (`[배경: …]`), null before any. */
  bg: string | null;
  /** The `[연출: …]`-style directions just before the current line, joined as the game joins them, shown with it only. */
  note: string | null;
  done: boolean;
};

const visible = (it: Item) => it.kind === 'speech' || it.kind === 'player' || it.kind === 'narration' || it.kind === 'choice'
  || (it.kind === 'direction' && it.tag.trim() === '시스템');

/**
 * What the preview shows for a direction other than `[배경]` (spec 2026-12-31-script-editor-polish §5):
 * like the game, nothing for a `[메모]` or for a sound cue without a sound's name in front; a sound
 * cue with one as `♪ 효과음 sfx_door`; any other as `태그: 글`.
 */
export function noteOf(tag: string, text: string): string | null {
  if (tag === '메모') return null;
  if (tag === '효과음' || tag === '음악') {
    if (tag === '음악' && text.trim().split(/\s+/)[0] === MUSIC_OFF) return `♪ 음악 ${MUSIC_OFF}`;
    const key = soundKey(text);
    return key === null ? null : `♪ ${tag} ${key}`;
  }
  return `${tag}: ${text}`;
}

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
    if (it.kind === 'flow' && isEndMarker(it.text)) return { ...c, stack, bg, note, done: true };
    if (it.kind === 'direction') {
      if (it.tag.trim() === '배경') bg = it.text;
      else {
        const shown = noteOf(it.tag.trim(), it.text);
        if (shown !== null) note = [note, shown].filter(n => n !== null).join(' / ');
      }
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

/**
 * Where an item sits as indices, stable across a save and a fresh parse (ids are not): the item's
 * index, then for each branch on the way the option index and the index in that branch.
 * @example positionOf(script.items, id) // '7' or '7.1.0'
 */
export function positionOf(items: Item[], id: string): string | null {
  const frames = pathTo(items, id);
  if (!frames) return null;
  const parts: number[] = [];
  frames.forEach((f, k) => {
    if (k > 0) {
      const host = frames[k - 1].items[frames[k - 1].i];
      parts.push(host.kind === 'choice' ? host.options.findIndex(o => o.branch === f.items) : 0);
    }
    parts.push(f.i);
  });
  return parts.join('.');
}

/** The frames down to a position from positionOf, or null when the script has no such place. */
function atPosition(items: Item[], pos: string): Frame[] | null {
  const nums = pos.split('.').map(Number);
  if (nums.some(n => !Number.isInteger(n) || n < 0) || nums.length % 2 === 0) return null;
  const frames: Frame[] = [];
  let list = items;
  for (let k = 0; k < nums.length; k += 2) {
    if (nums[k] >= list.length) return null;
    frames.push({ items: list, i: nums[k] });
    if (k + 1 < nums.length) {
      const host = list[nums[k]];
      const br = host.kind === 'choice' ? host.options[nums[k + 1]]?.branch : null;
      if (!br) return null;
      list = br;
    }
  }
  return frames;
}

/** A cursor on the first line to show, or on `from` (a position from positionOf) and its branch when given. */
export function start(script: Script, from?: string): Cursor {
  const stack = (from && atPosition(script.items, from)) || [{ items: script.items, i: 0 }];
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
