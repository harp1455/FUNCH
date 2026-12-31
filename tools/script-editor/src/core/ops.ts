// Edit operations on the document. Every one returns a new document and leaves the old one as
// it was (structural sharing), so the undo stack can keep earlier states as they are.
import { newId, type Choice, type ChoiceOption, type Item, type ItemKind, type ScriptDoc } from './model';
import { endsAll, passedAfterEnd } from './parse';

/** Where an item sits: the list holding it (a script's items or a branch) and its index. */
export type Loc = { list: Item[]; index: number };

/** Finds an item anywhere in the document, branches included. */
export function find(doc: ScriptDoc, id: string): Loc | null {
  const walk = (list: Item[]): Loc | null => {
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (it.id === id) return { list, index: i };
      if (it.kind === 'choice') {
        for (const o of it.options) {
          const r = o.branch && walk(o.branch);
          if (r) return r;
        }
      }
    }
    return null;
  };
  for (const s of doc.scripts) {
    const r = walk(s.items);
    if (r) return r;
  }
  return null;
}

type ListEdit = (list: Item[], index: number) => Item[];

function editIn(list: Item[], id: string, f: ListEdit): Item[] | null {
  const idx = list.findIndex(i => i.id === id);
  if (idx >= 0) return f(list, idx);
  for (let k = 0; k < list.length; k++) {
    const it = list[k];
    if (it.kind !== 'choice') continue;
    for (let o = 0; o < it.options.length; o++) {
      const br = it.options[o].branch;
      const nb = br && editIn(br, id, f);
      if (!nb) continue;
      const options = it.options.slice();
      options[o] = { ...options[o], branch: nb };
      const copy = list.slice();
      copy[k] = { ...it, options };
      return copy;
    }
  }
  return null;
}

function editDoc(doc: ScriptDoc, id: string, f: ListEdit): ScriptDoc {
  for (let s = 0; s < doc.scripts.length; s++) {
    const items = editIn(doc.scripts[s].items, id, f);
    if (!items) continue;
    const scripts = doc.scripts.slice();
    scripts[s] = { ...scripts[s], items };
    return { ...doc, scripts };
  }
  return doc;
}

/** The choice that holds option `optionId`, or null. */
export function choiceOf(doc: ScriptDoc, optionId: string): Choice | null {
  const walk = (list: Item[]): Choice | null => {
    for (const it of list) {
      if (it.kind !== 'choice') continue;
      if (it.options.some(o => o.id === optionId)) return it;
      for (const o of it.options) {
        const r = o.branch && walk(o.branch);
        if (r) return r;
      }
    }
    return null;
  };
  for (const s of doc.scripts) {
    const c = walk(s.items);
    if (c) return c;
  }
  return null;
}

/** Replaces the choice that holds option `optionId` with `f(choice, optionIndex)`. */
function editChoiceOf(doc: ScriptDoc, optionId: string, f: (c: Choice, o: number) => Choice): ScriptDoc {
  const c = choiceOf(doc, optionId);
  if (!c) return doc;
  const next = f(c, c.options.findIndex(o => o.id === optionId));
  return editDoc(doc, c.id, (list, i) => {
    const copy = list.slice();
    copy[i] = next;
    return copy;
  });
}

/** Inserts `item` after `afterId` (in the same list, branches included), or at the end of script `scriptIdx` when afterId is null. */
export function insertAfter(doc: ScriptDoc, scriptIdx: number, afterId: string | null, item: Item): ScriptDoc {
  if (afterId === null) {
    const scripts = doc.scripts.slice();
    const k = Math.max(0, Math.min(scriptIdx, scripts.length - 1)); // a tab index left over from a longer version
    scripts[k] = { ...scripts[k], items: [...scripts[k].items, item] };
    return { ...doc, scripts };
  }
  return editDoc(doc, afterId, (list, i) => [...list.slice(0, i + 1), item, ...list.slice(i + 1)]);
}

/** Puts `item` first in the branch of option `optionId` (creating the branch and its marker when it had none).
 * A choice that gets its first branch also gets a join when lines follow it, so those lines stay outside the branch. */
export function insertIntoBranch(doc: ScriptDoc, optionId: string, item: Item): ScriptDoc {
  const owner = choiceOf(doc, optionId);
  const loc = owner && find(doc, owner.id);
  const followed = !!loc && loc.index < loc.list.length - 1;
  return editChoiceOf(doc, optionId, (c, o) => {
    const needJoin = !c.join && followed && c.options.every(x => x.branch === null);
    const options = c.options.slice();
    // the old first line keeps its gap, so taking the new line out again gives the file back (review)
    const old = options[o].branch ?? [];
    options[o] = { ...options[o], markerGap: options[o].branch === null ? 1 : options[o].markerGap, branch: [{ ...item, gap: 0 }, ...old] };
    return needJoin ? { ...c, options, join: true, joinGap: 1 } : { ...c, options };
  });
}

/** Merges `patch` into one item (its id and kind stay). */
export function update(doc: ScriptDoc, id: string, patch: Partial<Item>): ScriptDoc {
  return editDoc(doc, id, (list, i) => {
    const copy = list.slice();
    copy[i] = { ...list[i], ...patch, id: list[i].id, kind: list[i].kind } as Item;
    return copy;
  });
}

/** Removes one item (a choice goes with its branches). The next line takes over its blank-line spacing. */
export function remove(doc: ScriptDoc, id: string, closeUp = false): ScriptDoc {
  return editDoc(doc, id, (list, i) => {
    const rest = list.slice(i + 1);
    // closeUp: a new empty line that goes leaves the next line's gap as it is (putting a line in never
    // changes it), so the file is as it was before the line went in
    if (rest.length && !closeUp) rest[0] = { ...rest[0], gap: list[i].gap };
    return [...list.slice(0, i), ...rest];
  });
}

/** Moves an item one place up (-1) or down (1) within its own list. At the edge it returns `doc` itself. */
export function move(doc: ScriptDoc, id: string, dir: -1 | 1): ScriptDoc {
  const loc = find(doc, id);
  if (!loc) return doc;
  const j = loc.index + dir;
  if (j < 0 || j >= loc.list.length) return doc;
  return editDoc(doc, id, (list, i) => {
    const copy = list.slice();
    [copy[i], copy[j]] = [copy[j], copy[i]];
    // the blank-line spacing belongs to the position, not to the line that moved
    const gi = list[i].gap, gj = list[j].gap;
    copy[i] = { ...copy[i], gap: gi };
    copy[j] = { ...copy[j], gap: gj };
    return copy;
  });
}

function cloneItem(it: Item): Item {
  if (it.kind !== 'choice') return { ...it, id: newId() };
  return { ...it, id: newId(), options: it.options.map(o => ({ ...o, id: newId(), branch: o.branch && o.branch.map(cloneItem) })) };
}

/** Inserts a copy (new ids) right after the item. */
export function duplicate(doc: ScriptDoc, id: string): ScriptDoc {
  return editDoc(doc, id, (list, i) => {
    const copy = cloneItem(list[i]);
    return [...list.slice(0, i + 1), copy, ...list.slice(i + 1)];
  });
}

/** Changes one option's text or effects. */
export function updateOption(doc: ScriptDoc, optionId: string, patch: Partial<Pick<ChoiceOption, 'text' | 'effects'>>): ScriptDoc {
  return editChoiceOf(doc, optionId, (c, o) => {
    const options = c.options.slice();
    options[o] = { ...options[o], ...patch };
    return { ...c, options };
  });
}

/** Adds an empty option (with an empty branch) at the end of a choice. */
export function addOption(doc: ScriptDoc, choiceId: string): ScriptDoc {
  return editDoc(doc, choiceId, (list, i) => {
    const c = list[i] as Choice;
    const copy = list.slice();
    copy[i] = { ...c, options: renumber([...c.options, blankOption()]) };
    return copy;
  });
}

/** Removes an option and its branch. A choice keeps at least one option. */
export function removeOption(doc: ScriptDoc, optionId: string): ScriptDoc {
  return editChoiceOf(doc, optionId, (c, o) => {
    if (c.options.length <= 1) return c;
    const { order, ...rest } = c;
    const kept = order?.filter(k => k !== o).map(k => (k > o ? k - 1 : k));
    const next: Choice = { ...rest, options: renumber(c.options.filter((_, k) => k !== o)) };
    return kept && kept.some((k, j) => j > 0 && k < kept[j - 1]) ? { ...next, order: kept } : next;
  });
}

/** Options numbered by position again (an edit to the list settles numbers written out of order). */
function renumber(options: ChoiceOption[]): ChoiceOption[] {
  return options.map(({ num: _num, ...o }) => o);
}

function blankOption(): ChoiceOption {
  return { id: newId(), text: '', effects: null, markerGap: 1, branch: [] };
}

/** A new empty item of `kind` with one blank line before it. `like` lends its speaker or tag. */
export function blank(kind: ItemKind, like?: Item): Item {
  const base = { id: newId(), gap: 1 };
  switch (kind) {
    case 'speech': return { ...base, kind, speaker: like?.kind === 'speech' ? like.speaker : '', text: '' };
    case 'player': return { ...base, kind, open: '"', close: '"', text: '' };
    case 'narration': return { ...base, kind, text: '' };
    case 'direction': return { ...base, kind, tag: like?.kind === 'direction' ? like.tag : '배경', text: '' };
    case 'flow': return { ...base, kind, text: '장면 끝' };
    case 'memo': return { ...base, kind, raw: '' };
    case 'choice': return { ...base, kind, title: '선택지', options: [blankOption(), blankOption()], join: true, joinGap: 1 };
  }
}

/** Puts `item` in place of the item with id `id` (kind changes allowed; `item` keeps the old id). */
export function replace(doc: ScriptDoc, id: string, item: Item): ScriptDoc {
  return editDoc(doc, id, (list, i) => {
    const copy = list.slice();
    copy[i] = { ...item, id, gap: list[i].gap } as Item;
    return copy;
  });
}

/** Sets a choice's title or join flag. */
export function updateChoice(doc: ScriptDoc, choiceId: string, patch: Partial<Pick<Choice, 'title' | 'join'>>): ScriptDoc {
  return editDoc(doc, choiceId, (list, i) => {
    const copy = list.slice();
    copy[i] = { ...(list[i] as Choice), ...patch };
    return copy;
  });
}

/** Removes every item of `ids` (one doc, so one undo step brings them all back). Ids already gone, such as a line of a removed choice's branch, are skipped. */
export function removeMany(doc: ScriptDoc, ids: readonly string[]): ScriptDoc {
  return ids.reduce((d, id) => (find(d, id) ? remove(d, id) : d), doc);
}

/**
 * Puts option `optionId`'s branch back to no section when it is empty in `doc` and had none in
 * `before`, with its marker gap, and the choice's join when that came with the branch. Used when a new
 * empty line that made the branch goes again, so the file is as it was (review).
 */
export function unmakeBranch(doc: ScriptDoc, optionId: string, before: ScriptDoc): ScriptDoc {
  const was = choiceOf(before, optionId);
  const wasOpt = was?.options.find(o => o.id === optionId);
  const now = choiceOf(doc, optionId)?.options.find(o => o.id === optionId);
  if (!was || !wasOpt || wasOpt.branch !== null || !now || now.branch === null || now.branch.length) return doc;
  return editChoiceOf(doc, optionId, (c, o) => {
    const options = c.options.slice();
    options[o] = { ...options[o], branch: null, markerGap: wasOpt.markerGap };
    const joinBack = !was.join && options.every(x => x.branch === null);
    return joinBack ? { ...c, options, join: was.join, joinGap: was.joinGap } : { ...c, options };
  });
}

/** Every row id in `doc`, branch rows included. */
export function allIds(doc: ScriptDoc): string[] {
  const out: string[] = [];
  const walk = (list: Item[]) => {
    for (const it of list) {
      out.push(it.id);
      if (it.kind === 'choice') for (const o of it.options) if (o.branch) walk(o.branch);
    }
  };
  for (const s of doc.scripts) walk(s.items);
  return out;
}

/** The choice and option whose branch holds the item directly (not a deeper choice's branch), or null for a line outside every branch. */
export function ownerOf(doc: ScriptDoc, itemId: string): { choice: Choice; option: number } | null {
  const walk = (list: Item[]): { choice: Choice; option: number } | null => {
    for (const it of list) {
      if (it.kind !== 'choice') continue;
      for (let o = 0; o < it.options.length; o++) {
        const b = it.options[o].branch;
        if (!b) continue;
        if (b.some(x => x.id === itemId)) return { choice: it, option: o };
        const r = walk(b);
        if (r) return r;
      }
    }
    return null;
  };
  for (const s of doc.scripts) {
    const r = walk(s.items);
    if (r) return r;
  }
  return null;
}

/** Puts `item` last in the branch of option `optionId` (or first, when the branch is empty: see insertIntoBranch). */
export function appendToBranch(doc: ScriptDoc, optionId: string, item: Item): ScriptDoc {
  const c = choiceOf(doc, optionId);
  const b = c?.options.find(o => o.id === optionId)?.branch;
  if (!b || b.length === 0) return insertIntoBranch(doc, optionId, item);
  const k = endingAt(b);
  if (k < 0) {
    // a choice with no (합류) that ends a script with another after it holds the `---` in its last branch (review)
    const r = ruleAt(b);
    return r >= 0 ? insertBefore(doc, b[r].id, item) : insertAfter(doc, 0, b[b.length - 1].id, item);
  }
  // a branch whose paths end keeps its ending ([장면 끝], a goto, a choice that ends every path) last,
  // with the notes after it: the game reads no line after it (review)
  return k === 0 ? insertIntoBranch(doc, optionId, item) : insertAfter(doc, 0, b[k - 1].id, item);
}

/** Puts `item` just before the row `beforeId`, in that row's list (branches included). */
export function insertBefore(doc: ScriptDoc, beforeId: string, item: Item): ScriptDoc {
  return editDoc(doc, beforeId, (list, i) => [...list.slice(0, i), i === 0 ? { ...item, gap: list[0].gap } : item, ...list.slice(i)]);
}

/**
 * Puts a new line where the toolbar puts it: after row `at`, or at the end of script `scriptIdx` when
 * `at` is null or gone; but never after a scene end, where the game refuses a line (review). A line
 * that would come after the ending of its list (an end marker, or a choice whose paths all end, with
 * the notes after it) goes before that ending, and after a choice whose paths all end (or that has
 * branch sections and no (합류)) it goes at the end of the last branch, before that branch's ending.
 */
export function insertNear(doc: ScriptDoc, scriptIdx: number, at: string | null, item: Item): ScriptDoc {
  const k = Math.max(0, Math.min(scriptIdx, doc.scripts.length - 1));
  const loc = at ? find(doc, at) : null;
  const list = loc ? loc.list : doc.scripts[k]?.items ?? [];
  const index = loc ? loc.index : list.length - 1;
  if (index < 0) return insertAfter(doc, k, null, item);
  const here = list[index];
  const lastBranch = (c: Choice) => [...c.options].reverse().find(o => o.branch !== null);
  if (here.kind === 'choice' && !reachesJoin(here) && lastBranch(here)) return appendToBranch(doc, lastBranch(here)!.id, item);
  const e = endingAt(list);
  if (e < 0 || index < e) {
    // a script with another after it in the file ends with the `---` between them: no line after it (review)
    const r = ruleAt(list);
    if (r >= 0 && index >= r) return insertBefore(doc, list[r].id, item);
    return loc ? insertAfter(doc, k, here.id, item) : insertAfter(doc, k, null, item);
  }
  const end = list[e];
  const into = end.kind === 'choice' ? lastBranch(end) : undefined;
  return into ? appendToBranch(doc, into.id, item) : insertBefore(doc, end.id, item);
}

/** The `---` line that closes a script when another script follows it in the file (kept as a memo row). */
const isRule = (it: Item) => it.kind === 'memo' && it.raw.trim() === '---';

/**
 * True when row `index` is the last of its list but for blank lines and the `---` that closes a script
 * with another after it in the file.
 */
export function lastInList(items: Item[], index: number): boolean {
  const r = ruleAt(items);
  const end = r >= 0 ? r : items.length;
  return items.slice(index + 1, end).every(it => it.kind === 'memo' && it.raw.trim() === '');
}

/** The index of the `---` that closes the list, past blank lines, or -1. */
function ruleAt(items: Item[]): number {
  let k = items.length - 1;
  while (k >= 0 && items[k].kind === 'memo' && (items[k] as { raw: string }).raw.trim() === '') k--;
  return k >= 0 && isRule(items[k]) ? k : -1;
}

/**
 * Where a list's ending is: the index of its last row, past blank lines, the notes the game passes
 * over after an end and the `---` before a next script, when that row ends every path through the
 * list; else -1.
 */
function endingAt(items: Item[]): number {
  let k = items.length - 1;
  while (k >= 0 && (passedAfterEnd(items[k]) || isRule(items[k]))) k--;
  return k >= 0 && endsAll(items.slice(0, k + 1)) ? k : -1;
}

/** True when some path through the choice goes on to its `(합류)`: it joins, and not every branch has ended. */
export function reachesJoin(c: Choice): boolean {
  return c.join && !c.options.every(o => o.branch !== null && o.branch.length > 0 && endingAt(o.branch) >= 0);
}

/**
 * The speaker of the last speech line read before the item `id` on its way through the script: up its
 * own list, then up the list around the choice whose branch holds it, and so on. 🅄 lines, narration and
 * directions are passed over; an earlier choice's branches that lead on are read (lastSpeakerIn). Null
 * when no one has spoken before it.
 * @example lastSpeakerBefore(doc, choice.id) // '이준'
 */
export function lastSpeakerBefore(doc: ScriptDoc, id: string): string | null {
  let at = id;
  for (;;) {
    const loc = find(doc, at);
    if (!loc) return null;
    const found = lastSpeakerIn(loc.list, loc.index - 1);
    if (found !== null) return found;
    const owner = ownerOf(doc, at);
    if (!owner) return null;
    at = owner.choice.id;
  }
}

/**
 * The speaker of the last speech line in `list` up to row `from`, read backward. An earlier choice is
 * looked into: of its branches that go on to its join, the one shown last (it stands right above);
 * when that one has no speech, the search goes on above the choice (review).
 */
function lastSpeakerIn(list: Item[], from: number): string | null {
  for (let i = from; i >= 0; i--) {
    const it = list[i];
    if (it.kind === 'speech' && it.speaker.trim() !== '') return it.speaker;
    if (it.kind !== 'choice') continue;
    for (let k = it.options.length - 1; k >= 0; k--) {
      const b = it.options[k].branch;
      if (!b || !b.length || endingAt(b) >= 0) continue;
      const found = lastSpeakerIn(b, b.length - 1);
      if (found !== null) return found;
      break;
    }
  }
  return null;
}
