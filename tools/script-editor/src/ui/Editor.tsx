import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { fromChip } from '../core/count';
import { convert, frameSlots, hasKey, keyBefore, nextFrame, setHeader, setHeading, speakersIn, textOf } from '../core/docs';
import { isPicked, MAY_BE_EMPTY, usedValues, type Used } from '../core/picks';
import { parseEffects } from '../core/game';
import type { Choice, Item, ItemKind, ScriptDoc } from '../core/model';
import * as ops from '../core/ops';
import { parse } from '../core/parse';
import { positionOf } from '../core/play';
import { serialize, type Owner } from '../core/serialize';
import type { Settings } from '../core/settings';
import { serverApi, type ServerConn } from '../server/client';
import { noteAsked } from '../server/publishWatch';
import { serverAssets } from '../server/assets';
import { getLink, setLink, uploadDoc, type Link } from '../server/sync';
import { dropSaver, makeSaver, saverFor, type Saver, type SaveState } from '../store/saver';
import type { Store, StoredDoc, Version } from '../store/store';
import { go } from './App';
import { ExportSheet } from './ExportSheet';
import { Icon, type IconName } from './icons';
import { Items, type RowCtx } from './Rows';
import { DirectiveSheet, KindSheet, type AssetState } from './DirectiveSheet';
import { Confirm, Sheet, toast } from './Sheet';

type SheetState =
  | { t: 'speaker'; itemId: string | null }
  | { t: 'kind' }
  | { t: 'directive'; itemId: string | null; tag: string }
  | { t: 'choice'; choiceId: string }
  | { t: 'effects'; optionId: string }
  | { t: 'info' }
  | { t: 'export' }
  | { t: 'delete'; itemIds: string[] }
  | { t: 'conflict'; name: string; current: { etag: string; md: string } | null; linked: boolean };

const UNDO_MAX = 50;
const SAVE_MS = 500;
const clean = (s: string) => fromChip(s).replace(/\s*\n\s*/g, ' ').trim();

/** The first line of a branch, and the line after a choice's join (spec 2026-12-31-script-editor-polish §4.2): the
 * speech of whoever spoke last before the choice, else narration. */
function reactionLine(doc: ScriptDoc, choiceId: string): Item {
  const speaker = ops.lastSpeakerBefore(doc, choiceId);
  return speaker === null ? ops.blank('narration') : ({ ...ops.blank('speech'), speaker } as Item);
}

/** Up to four speakers for the line `id`'s speaker strip: the last ones to speak before it, then the
 * script's speakers, then the cast (spec §4.3). */
function stripSpeakers(doc: ScriptDoc, si: number, id: string, settings: Settings): string[] {
  const out: string[] = [];
  const add = (n: string | null | undefined) => { if (n && n.trim() && !out.includes(n)) out.push(n); };
  const loc = ops.find(doc, id);
  const it = loc?.list[loc.index];
  if (it?.kind === 'speech') add(it.speaker);
  let at: string | null = id;
  while (at !== null && out.length < 4) {
    const l = ops.find(doc, at);
    if (!l) break;
    for (let i = l.index - 1; i >= 0 && out.length < 4; i--) { const x = l.list[i]; if (x.kind === 'speech') add(x.speaker); }
    at = ops.ownerOf(doc, at)?.choice.id ?? null;
  }
  const one = { ...doc, scripts: [doc.scripts[si] ?? doc.scripts[0]] };
  for (const n of speakersIn(one)) add(n);
  for (const c of settings.cast) add(c.names[0]);
  return out.slice(0, 4);
}

export function Editor({ store, id, settings, conn = null }: { store: Store; id: string; settings: Settings; conn?: ServerConn | null }) {
  const [stored, setStored] = useState<StoredDoc | null>(null);
  const [doc, setDocState] = useState<ScriptDoc | null>(null);
  const [siRaw, setSi] = useState(0);
  // a restored version or an undo can have fewer scripts than the tab that was open (review E-05)
  const si = Math.max(0, Math.min(siRaw, (doc?.scripts.length ?? 1) - 1));
  const [editing, setEditing] = useState<string | null>(null);
  /** The rows picked by a long press (and taps after it), in the order picked. */
  const [selected, setSelected] = useState<string[]>([]);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [, bump] = useState(0);
  const docRef = useRef<ScriptDoc | null>(null);
  const storedRef = useRef<StoredDoc | null>(null);
  const saver = useRef<Saver | null>(null);
  const editingRef = useRef<string | null>(null);
  const anchor = useRef<string | null>(null);
  /** The row or option (`o:` key) last opened or selected: where the ✎N button goes on from once nothing is open. */
  const lastKey = useRef<string | null>(null);
  const live = useRef('');
  const draftTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const alive = useRef(true);
  const undo = useRef<ScriptDoc[]>([]);
  const redo = useRef<ScriptDoc[]>([]);
  // the script server (spec 2026-12-21-script-server-design §6): the link says which server version
  // this doc came from; its text differing from the link's is the temporary save
  const api = useMemo(() => (conn ? serverApi(conn) : null), [conn]);
  const [link, setLinkState] = useState<Link | null | undefined>(undefined);
  const [sending, setSending] = useState(false);
  useEffect(() => { if (conn) void getLink(store, id, conn.url).then(l => setLinkState(l ?? null)); }, [conn, id]);

  // the directive picker's lists (spec 2026-12-31-script-editor-polish §2.3): the values the device's
  // other scripts use (read once, newest first; this doc's are read as it is now) and the server's names
  const others = useRef<ScriptDoc[]>([]);
  useEffect(() => {
    void (async () => {
      const metas = (await store.list()).filter(m => m.id !== id).sort((a, b) => b.updatedAt - a.updatedAt);
      const docs: ScriptDoc[] = [];
      for (const m of metas) {
        const d = await store.get(m.id);
        if (d) docs.push(parse(d.md));
      }
      others.current = docs;
    })();
  }, [id]);
  const usedNow = (): Used => usedValues([docRef.current!, ...others.current]);
  const [assetState, setAssetState] = useState<AssetState>({ assets: null, busy: false, error: null, server: !!conn });
  const refreshAssets = async (force: boolean) => {
    if (!api) return;
    setAssetState(a => ({ ...a, busy: true, server: true }));
    const r = await serverAssets(store, api, force);
    if (alive.current) setAssetState({ assets: r.assets, busy: false, error: r.error, server: true });
  };
  useEffect(() => { if (api) void refreshAssets(false); }, [api]);
  // and again when a picker opens, once the kept list is 10 minutes old (spec §2.3; kept lists cost nothing)
  const pickerOpen = sheet?.t === 'directive' || sheet?.t === 'kind';
  useEffect(() => { if (api && pickerOpen && !assetState.busy) void refreshAssets(false); }, [pickerOpen]);

  /**
   * A line whose own name tag was tapped while it was being written: its box opens again when the
   * sheet closes, so it is written on, or goes by the usual rules if it is left empty (review).
   */
  const reopen = useRef<string | null>(null);
  /** Ids of the rows read from a file (opening, 이 판으로 되돌리기, 서버 것 받기): never a line this editor put in. */
  const fileRows = useRef(new Set<string>());
  const fromFile = (d: ScriptDoc) => { for (const x of ops.allIds(d)) fileRows.current.add(x); };
  useEffect(() => {
    if (sheet || !reopen.current) return;
    const rid = reopen.current;
    const loc = ops.find(docRef.current!, rid);
    const now = loc?.list[loc.index];
    // a picked directive (opened in a box from a ✎ frame) left empty goes, as an emptied line does;
    // reopen is still set, so its undo step does not hold the empty line
    if (now && now.kind === 'direction' && isPicked(now.tag) && !now.text.trim() && !MAY_BE_EMPTY.has(now.tag.trim())) apply(removeLine(docRef.current!, rid));
    reopen.current = null;
    if (now && (now.kind === 'speech' || now.kind === 'player' || now.kind === 'narration' || (now.kind === 'direction' && !isPicked(now.tag)))) setEdit(rid);
  }, [sheet]);

  /** The row opened by Backspace from the line below: its box puts the caret at the end, ✎ or not (spec §3). */
  const caretEnd = useRef<string | null>(null);

  const setEdit = (v: string | null) => { caretEnd.current = null; editingRef.current = v; setEditing(v); if (v) lastKey.current = v; if (v && !v.startsWith('o:')) anchor.current = v; };

  /**
   * When the doc goes from `before` to `after` (an edit, undo, redo) and the row where the next new
   * line goes (the anchor) is not in `after`, the anchor moves, by `before`'s rows, to the nearest row
   * still there: the one above in the same list, else the start of the branch that held it (`b:`
   * and the option id; a line after the choice would come after a branch's [장면 끝]), else the choice
   * when that option went too (and on up), else the one below. So the next line is never put at the
   * end of the script (review).
   */
  const anchorOff = (before: ScriptDoc, after: ScriptDoc) => {
    // a branch start counts while that option still has its branch section (review)
    const there = (id: string) => (id.startsWith('b:') ? hasBranch(after, id.slice(2)) : !!ops.find(after, id));
    const near = (id: string): string | null => {
      if (id.startsWith('b:')) {
        const c = ops.choiceOf(before, id.slice(2));
        return c ? (there(c.id) ? c.id : near(c.id)) : null;
      }
      const loc = ops.find(before, id);
      if (!loc) return null;
      for (let i = loc.index - 1; i >= 0; i--) if (there(loc.list[i].id)) return loc.list[i].id;
      const owner = ops.ownerOf(before, id);
      if (owner) {
        const opt = `b:${owner.choice.options[owner.option].id}`;
        return there(opt) ? opt : there(owner.choice.id) ? owner.choice.id : near(owner.choice.id);
      }
      for (let i = loc.index + 1; i < loc.list.length; i++) if (there(loc.list[i].id)) return loc.list[i].id;
      return null;
    };
    if (anchor.current && !there(anchor.current)) anchor.current = near(anchor.current);
    // the next ✎ line is looked for from the place before the one that went, row or option (review)
    if (lastKey.current && !hasKey(after, lastKey.current)) lastKey.current = keyBefore(before, after, lastKey.current);
  };
  /** True when option `optionId` is in `d` with a branch section (`(N 선택)`). */
  const hasBranch = (d: ScriptDoc, optionId: string) => !!ops.choiceOf(d, optionId)?.options.find(o => o.id === optionId)?.branch;

  // load, and keep a version of what was there when the doc was opened
  useEffect(() => {
    void (async () => {
      const d = await store.get(id);
      if (!d) { go('#/'); return; }
      // a write of this doc still waiting from an editor that closed: take it over (review E-07)
      const sv = saverFor(d, first => makeSaver((x, base) => store.putIf(x, base), first, () => {}));
      sv.onState = (st: SaveState) => {
        if (st === 'failed') toast('저장하지 못했습니다. 잠시 뒤 다시 저장합니다');
        if (st === 'conflict') {
          toast('다른 곳에서 바뀐 대본입니다. 저장 못 한 글은 판으로 남겼습니다');
          if (alive.current) go('#/');
        }
        storedRef.current = sv.written;
      };
      saver.current = sv;
      const shown = sv.pending ?? d;
      storedRef.current = sv.written;
      setStored(shown);
      const p = parse(shown.md);
      fromFile(p);
      docRef.current = p;
      setDocState(p);
      const [last] = await store.versions(id);
      if (!last || last.md !== d.md) await store.addVersion({ docId: id, at: Date.now(), md: d.md });
    })();
  }, [id]);

  /** The doc with what is typed in the open edit box, as committing it would make it (review E-08). */
  const withTyped = (d: ScriptDoc): ScriptDoc => {
    const e = editingRef.current;
    if (!e) return d;
    if (e.startsWith('o:')) {
      const o = ops.choiceOf(d, e.slice(2))?.options.find(x => x.id === e.slice(2));
      const text = clean(live.current);
      // as for lines, an emptied box is not written here (the blur's commit decides): review
      return o && text && text !== o.text ? ops.updateOption(d, o.id, { text }) : d;
    }
    const loc = ops.find(d, e);
    if (!loc) return d;
    const it = loc.list[loc.index];
    const text = it.kind === 'memo' ? fromChip(live.current) : clean(live.current);
    if (!text || text === textOf(it)) return d;
    return ops.update(d, e, (it.kind === 'memo' ? { raw: text } : { text }) as Partial<Item>);
  };

  /**
   * Writes the doc now, with the line being typed. A failed write is kept and retried by the saver
   * (review E-01). True when the store holds this editor's text: not when the write failed, or the
   * doc was written by something else or deleted meanwhile (the saver stopped, review E-10).
   */
  const saveNow = async (): Promise<boolean> => {
    const d = docRef.current, sv = saver.current;
    if (!d || !sv) return false;
    clearTimeout(draftTimer.current);
    // an empty line still being written is not stored: the game refuses one (review)
    let out = withTyped(d);
    const open = emptyOpen(out);
    if (open) out = open.fresh ? withoutFresh(out, open.id) : ops.remove(out, open.id);
    await sv.save(serialize(out), out.title || sv.written.name);
    storedRef.current = sv.written;
    return !sv.stopped && !sv.pending;
  };

  // autosave shortly after each change; flush when the page hides or the editor closes
  useEffect(() => {
    if (!doc) return;
    const t = setTimeout(() => void saveNow(), SAVE_MS);
    return () => clearTimeout(t);
  }, [doc]);
  useEffect(() => {
    const hide = () => {
      if (document.visibilityState === 'hidden') {
        (document.activeElement as HTMLElement | null)?.blur?.();
        void saveNow();
      }
    };
    document.addEventListener('visibilitychange', hide);
    addEventListener('pagehide', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      removeEventListener('pagehide', hide);
      alive.current = false;
      void saveNow();
      // a write still failing goes on in the background; only say what became of it
      const sv = saver.current;
      if (sv) sv.onState = st => { if (st === 'conflict') toast('다른 곳에서 바뀐 대본이라, 저장 못 한 글은 판으로 남겼습니다'); };
    };
  }, []);

  /** Makes `next` the document; by default the previous state goes on the undo stack. */
  /**
   * The open row of `d` when it is an empty line still being written, one that would go if left so:
   * `fresh` when this editor put it in (the last undo step does not have it), not fresh when a speaker
   * change emptied a line that has text in the last step. A row that is empty in the last step too, or
   * with no step yet, is as the file had it: an ordinary row, so null (review).
   */
  const emptyOpen = (d: ScriptDoc): { id: string; fresh: boolean } | null => {
    // a line whose box is shut only while its own tag's sheet is open is still being written
    const e = editingRef.current ?? reopen.current;
    if (!e || e.startsWith('o:')) return null;
    const loc = ops.find(d, e);
    const it = loc?.list[loc.index];
    if (!it || textOf(it).trim()) return null;
    if (!(it.kind === 'speech' || it.kind === 'player' || it.kind === 'narration' || (it.kind === 'direction' && !MAY_BE_EMPTY.has(it.tag.trim())))) return null;
    const top = undo.current[undo.current.length - 1];
    if (!top) return null;
    const was = ops.find(top, e);
    // a row from a file restored or taken anew has an id the last step lacks, and is no new line (review)
    if (!was) return fileRows.current.has(e) ? null : { id: e, fresh: true };
    return textOf(was.list[was.index]).trim() ? { id: e, fresh: false } : null;
  };
  /** True when `id` is the open empty line this editor just put in: taking it out gives the file back as it was. */
  const freshEmpty = (d: ScriptDoc, id: string) => { const o = emptyOpen(d); return !!o && o.fresh && o.id === id; };
  /** `d` without the new empty line `id`, as before it went in: a branch section it made goes with it (review). */
  const withoutFresh = (d: ScriptDoc, id: string): ScriptDoc => {
    const own = ops.ownerOf(d, id);
    const out = ops.remove(d, id, true);
    const top = undo.current[undo.current.length - 1];
    return own && top ? ops.unmakeBranch(out, own.choice.options[own.option].id, top) : out;
  };
  /**
   * True when `id` is the open row, empty, and this editor just put it in (the last undo step lacks
   * it, and no file brought it): also a `[메모]` `[효과음]` `[음악]`, which may stay empty (review).
   */
  const newEmpty = (d: ScriptDoc, id: string) => {
    if (freshEmpty(d, id)) return true;
    if ((editingRef.current ?? reopen.current) !== id) return false;
    const loc = ops.find(d, id);
    const it = loc?.list[loc.index];
    const top = undo.current[undo.current.length - 1];
    return !!it && it.kind === 'direction' && MAY_BE_EMPTY.has(it.tag.trim()) && !it.text.trim()
      && !!top && !ops.find(top, id) && !fileRows.current.has(id);
  };
  /** Takes the line `id` out: a new empty one as if it never went in, any other as 삭제 does. */
  const removeLine = (d: ScriptDoc, id: string) => (newEmpty(d, id) ? withoutFresh(d, id) : ops.remove(d, id));
  /**
   * 이 줄 지우기 in a directive's sheet. A new empty `[효과음]` `[음악]` `[메모]` (the last step lacks
   * it, no file brought it) has no box to be open in, so newEmpty cannot see it: it goes as if it
   * never went in, and the step that put it in is spent (review).
   */
  const removeFromSheet = (id: string) => {
    const d = docRef.current!;
    const loc = ops.find(d, id);
    const it = loc?.list[loc.index];
    const top = undo.current[undo.current.length - 1];
    if (it && it.kind === 'direction' && MAY_BE_EMPTY.has(it.tag.trim()) && !it.text.trim() && top && !ops.find(top, id) && !fileRows.current.has(id)) {
      const out = withoutFresh(d, id);
      if (serialize(top) === serialize(out)) {
        undo.current.pop();
        redo.current = [];
        apply(out, false);
        return;
      }
    }
    apply(removeLine(d, id));
  };

  const apply = (next: ScriptDoc, keepUndo = true) => {
    const cur = docRef.current;
    if (!cur || next === cur) return;
    // a change that leaves the file as it is (a pick of the value a row has) is no step, and keeps
    // what 다시 하기 can bring back (review)
    if (keepUndo && serialize(next) === serialize(cur)) {
      anchorOff(cur, next);
      pruneSelected(next);
      docRef.current = next;
      setDocState(next);
      return;
    }
    if (keepUndo) {
      // an undo step never holds an empty line still being written: undo would bring it back closed
      // and empty, a line the game refuses; a step that changes nothing else is not kept (review)
      const open = emptyOpen(cur);
      const top = undo.current[undo.current.length - 1];
      const e = editingRef.current ?? reopen.current;
      // a new empty [메모] [효과음] [음악] (which may stay empty) is a new line like any other here:
      // the step leaves it out, so a line written in one go goes with one undo (review)
      const fresh = open?.fresh ? open.id : !open && e && newEmpty(cur, e) ? e : null;
      if (!open && !fresh) undo.current.push(cur);
      else if (fresh) {
        const step = withoutFresh(cur, fresh);
        const s = serialize(step);
        // only the empty line went: the step that put it in is spent, as on the undo button
        if (s === serialize(next)) { if (top && serialize(top) === s) undo.current.pop(); }
        // the step that put the line in is the same doc already: one press undoes it
        else if (!top || serialize(top) !== s) undo.current.push(step);
      }
      // otherwise a speaker change emptied a line with text: the last step has it as it was (review)
      if (undo.current.length > UNDO_MAX) undo.current.shift();
      redo.current = [];
    }
    anchorOff(cur, next);
    pruneSelected(next);
    docRef.current = next;
    setDocState(next);
  };
  /** Takes out of the picked rows those `next` no longer has (a restore gives new ids, an option's branch goes): review. */
  const pruneSelected = (next: ScriptDoc) => setSelected(s => {
    const kept = s.filter(x => ops.find(next, x));
    return kept.length === s.length ? s : kept;
  });

  /**
   * Before 되돌리기 or 다시 하기: saves the open box, except an empty row as the file had it, left empty,
   * whose box only closes (saving it would take it away, a step of its own).
   */
  const settleBox = () => {
    const e = editingRef.current;
    const loc = e && !e.startsWith('o:') && !emptyOpen(docRef.current!) ? ops.find(docRef.current!, e) : null;
    if (loc && !textOf(loc.list[loc.index]).trim() && !clean(live.current)) setEdit(null);
    else flushEdit();
  };

  /** Saves what is typed in the open edit box (used before a toolbar action runs). */
  const flushEdit = () => {
    const e = editingRef.current;
    if (!e) return;
    if (e.startsWith('o:')) commitOption(e.slice(2), live.current, 'blur');
    else commit(e, live.current, 'blur');
  };

  /**
   * Where Enter on an empty line inside a branch goes (spec 2026-12-31-script-editor-polish §4.1), in
   * `doc` (the line already removed): a new line in the next option's branch (first when it is empty,
   * last otherwise), or after the last branch a new line after the choice when it joins and ends its
   * list. Null: nowhere, the edit ends.
   */
  const nextPlace = (before: ScriptDoc, doc: ScriptDoc, itemId: string): { doc: ScriptDoc; id: string } | null => {
    const owner = ops.ownerOf(before, itemId);
    if (!owner) return null;
    const loc = ops.find(doc, owner.choice.id);
    const c = loc?.list[loc.index];
    if (!loc || !c || c.kind !== 'choice') return null;
    const line = reactionLine(doc, c.id);
    const o = c.options[owner.option + 1];
    if (o) return { doc: ops.appendToBranch(doc, o.id, line), id: line.id };
    // right under the (합류) line, as the drafts write it
    // only when a path reaches the join: under a join every branch has ended, the game reads no line
    if (ops.reachesJoin(c) && ops.lastInList(loc.list, loc.index)) return { doc: ops.insertAfter(doc, si, c.id, { ...line, gap: 0 }), id: line.id };
    return null;
  };

  const commit = (itemId: string, raw: string, how: 'enter' | 'blur' | 'back', rest?: string[]) => {
    if (editingRef.current !== itemId) return;
    const cur = docRef.current!;
    const loc = ops.find(cur, itemId);
    if (!loc) { setEdit(null); return; }
    const it = loc.list[loc.index];
    let text = it.kind === 'memo' ? fromChip(raw) : clean(raw);
    const textual = it.kind === 'speech' || it.kind === 'player' || it.kind === 'narration';
    let lines = rest ?? [];
    // pasted text that starts with a line break: its first line is the first one with words (review E-02)
    if (!text && textual && lines.length) { text = clean(lines[0]); lines = lines.slice(1); }
    // a row that cannot be followed by new rows keeps the pasted lines on its own line
    if (lines.length && !(textual || it.kind === 'direction')) {
      text = [text, ...lines.map(l => (it.kind === 'memo' ? fromChip(l) : clean(l)))].filter(Boolean).join(' ');
      lines = [];
      toast('여러 줄을 한 줄로 이었습니다');
    }
    let next = cur;
    if (how === 'back') {
      // Backspace in an empty line: the line goes and the one above it opens (spec §3)
      const prev = loc.index > 0 ? loc.list[loc.index - 1] : null;
      apply(removeLine(cur, itemId));
      const up = prev && prev.kind !== 'choice' && !(prev.kind === 'direction' && isPicked(prev.tag)) ? prev.id : null;
      setEdit(up);
      caretEnd.current = up;
      return;
    }
    // an emptied line goes; only [메모], [효과음], [음악] may stay empty (places to fill, spec §3).
    // Lines pasted into an emptied direction take its place as narration (review)
    const dropDirection = !text && it.kind === 'direction' && !MAY_BE_EMPTY.has(it.tag.trim());
    // an emptied [장면 끝] or [→ …] goes as Backspace takes it; kept, it would be written "[]" (review)
    if (!text && it.kind === 'flow') {
      apply(removeLine(cur, itemId));
      setEdit(null);
      return;
    }
    if (!text && (textual || dropDirection) && !(dropDirection && how === 'enter' && lines.length)) {
      next = removeLine(cur, itemId);
      const to = how === 'enter' && !lines.length && textual ? nextPlace(cur, next, itemId) : null;
      apply(to ? to.doc : next);
      setEdit(to ? to.id : null);
      return;
    }
    if (text !== textOf(it)) next = ops.update(next, itemId, (it.kind === 'memo' ? { raw: text } : { text }) as Partial<Item>);
    if (how === 'enter' && (textual || it.kind === 'direction')) {
      let after = itemId;
      const kind: ItemKind = it.kind === 'direction' ? 'narration' : it.kind;
      // never after a scene end (a note may follow it): insertNear puts the first new line before the
      // ending, and each next one follows the one before (review)
      for (const line of lines) {
        const extra = { ...ops.blank(kind, it), text: clean(line) } as Item;
        next = ops.insertNear(next, si, after, extra);
        after = extra.id;
      }
      const fresh = ops.blank(kind, it);
      next = ops.insertNear(next, si, after, fresh);
      if (dropDirection) next = ops.remove(next, itemId);
      apply(next);
      setEdit(fresh.id);
      return;
    }
    apply(next);
    setEdit(null);
  };

  const commitOption = (optionId: string, raw: string, how: 'enter' | 'blur' | 'back', rest?: string[]) => {
    if (editingRef.current !== `o:${optionId}`) return;
    const cur = docRef.current!;
    const c = ops.choiceOf(cur, optionId);
    const k = c ? c.options.findIndex(x => x.id === optionId) : -1;
    const o = c?.options[k];
    if (how === 'back') {
      // Backspace in an empty option: it goes and the one above it opens, but only when nothing hangs
      // on it (no effects, no branch lines) and the choice keeps one; else the box stays (review)
      if (c && o && c.options.length > 1 && !o.effects && !o.branch?.length) {
        apply(ops.removeOption(cur, optionId));
        const prev = c.options[k - 1] ?? null;
        setEdit(prev ? `o:${prev.id}` : null);
        caretEnd.current = prev ? `o:${prev.id}` : null;
      }
      return;
    }
    // a choice is one line: pasted lines are joined, not dropped
    const text = [raw, ...(rest ?? [])].map(clean).filter(Boolean).join(' ');
    if (rest?.length) toast('선택지는 한 줄이라 붙여 넣은 줄을 이었습니다');
    let d = o && text !== o.text ? ops.updateOption(cur, optionId, { text }) : cur;
    // Enter goes on to the next option, as it goes on to a new line in the rows; after the last one of a
    // choice whose branches are all empty, to the first line of option 1's branch (spec §4.1)
    const next = how === 'enter' && !rest?.length ? c?.options[k + 1] : undefined;
    // (a choice written with no branch sections, effects only, just ends the edit: review)
    if (c && !next && how === 'enter' && !rest?.length && c.options.every(x => x.branch !== null && x.branch.length === 0)) {
      const line = reactionLine(d, c.id);
      d = ops.insertIntoBranch(d, c.options[0].id, line);
      apply(d);
      setEdit(line.id);
      return;
    }
    if (d !== cur) apply(d);
    setEdit(next ? `o:${next.id}` : null);
  };

  /** The line being typed becomes another speaker's (or 🅄's, or narration); the edit box stays open (spec §4.3). */
  const retype = (kind: 'speech' | 'player' | 'narration', speaker?: string) => {
    const e = editingRef.current;
    if (!e || e.startsWith('o:')) return;
    const cur = docRef.current!;
    const loc = ops.find(cur, e);
    const it = loc?.list[loc.index];
    if (!it || !(it.kind === 'speech' || it.kind === 'player' || it.kind === 'narration')) return;
    if (it.kind === kind && (kind !== 'speech' || (it.kind === 'speech' && it.speaker === speaker))) return;
    apply(ops.replace(cur, e, convert({ ...it, text: clean(live.current) }, kind, speaker)));
  };

  /** 지우기 on the strip: the line (or option) being edited goes. */
  const dropEditing = () => {
    const e = editingRef.current;
    if (!e) return;
    // what is typed goes in as a step of its own: one undo brings it back, the next the text before (review)
    const typed = withTyped(docRef.current!);
    if (typed !== docRef.current) apply(typed);
    const cur = docRef.current!;
    if (e.startsWith('o:')) {
      const c = ops.choiceOf(cur, e.slice(2));
      if (c && c.options.length > 1) apply(ops.removeOption(cur, e.slice(2)));
    } else apply(removeLine(cur, e));
    setEdit(null);
  };

  /** Inserts a new item after the anchor (the row being edited or selected), or at the end. */
  const insert = (item: Item, editAfter = true) => {
    flushEdit();
    const cur = docRef.current!;
    // the last picked row still there (an undo may have taken one away), else the anchor (review)
    const at = [...selected].reverse().find(x => ops.find(cur, x)) ?? anchor.current;
    const one = cur.scripts[si] ? { ...cur, scripts: [cur.scripts[si]] } : null;
    const loc = at && !at.startsWith('b:') && one ? ops.find(one, at) : null;
    // never after a scene end: insertNear puts the line before the ending it would follow (review)
    if (at?.startsWith('b:') && one && hasBranch(one, at.slice(2))) apply(ops.insertIntoBranch(cur, at.slice(2), item));
    else apply(ops.insertNear(cur, si, loc ? at : null, item));
    setSelected([]);
    // the next line put in goes after this one
    anchor.current = item.id;
    lastKey.current = item.id;
    if (editAfter) setEdit(item.kind === 'choice' ? `o:${item.options[0].id}` : item.id);
  };

  /** Removes the picked rows in one step; one undo brings them back. */
  const dropSelected = (ids: string[]) => {
    flushEdit();
    apply(ops.removeMany(docRef.current!, ids));
    setSelected([]);
    if (ids.length > 1) toast(`${ids.length}줄을 지웠습니다. 되돌리기로 살릴 수 있습니다`);
  };

  const ctx: RowCtx = {
    editing, selected, settings, live, caretEnd: caretEnd.current,
    // the line being typed is saved too, shortly after each keystroke (review E-08)
    typed: () => { clearTimeout(draftTimer.current); draftTimer.current = setTimeout(() => void saveNow(), SAVE_MS); },
    // while rows are picked a tap adds the row or takes it out (spec §3)
    tap: it => {
      if (selected.length) { flushEdit(); setEdit(null); setSelected(s => (s.includes(it.id) ? s.filter(x => x !== it.id) : [...s, it.id])); return; }
      flushEdit();
      if (it.kind === 'direction' && isPicked(it.tag)) { setEdit(null); anchor.current = it.id; lastKey.current = it.id; setSheet({ t: 'directive', itemId: it.id, tag: it.tag.trim() }); }
      else setEdit(it.id);
    },
    hold: it => {
      flushEdit(); setEdit(null);
      // the save may have taken the held line away (it was empty): then nothing is picked
      if (!ops.find(docRef.current!, it.id)) return;
      setSelected(s => (s.includes(it.id) ? s : [...s, it.id])); anchor.current = it.id; lastKey.current = it.id;
    },
    tagTap: it => {
      // a box is never open while rows are picked; one left open is saved first (review)
      if (selected.length) { flushEdit(); setEdit(null); setSelected(s => (s.includes(it.id) ? s.filter(x => x !== it.id) : [...s, it.id])); return; }
      if (editingRef.current === it.id) {
        // its own name tag: what is typed is kept, even nothing, so the sheet has the line to change (review)
        const cur = docRef.current!;
        const loc = ops.find(cur, it.id);
        const now = loc?.list[loc.index];
        const t = clean(live.current);
        if (now && now.kind !== 'memo' && t !== textOf(now)) apply(ops.update(cur, it.id, { text: t } as Partial<Item>));
        setEdit(null);
        reopen.current = it.id;
      } else flushEdit();
      if (it.kind === 'direction') { setEdit(null); anchor.current = it.id; lastKey.current = it.id; setSheet({ t: 'directive', itemId: it.id, tag: it.tag.trim() }); }
      else setSheet({ t: 'speaker', itemId: it.id });
    },
    commit, commitOption,
    editOption: optionId => { flushEdit(); setSelected([]); setEdit(`o:${optionId}`); },
    openChoice: c => { flushEdit(); setSheet({ t: 'choice', choiceId: c.id }); },
    openEffects: optionId => { flushEdit(); setSheet({ t: 'effects', optionId }); },
    addToBranch: optionId => {
      flushEdit();
      const c = ops.choiceOf(docRef.current!, optionId);
      const fresh = c ? reactionLine(docRef.current!, c.id) : ops.blank('narration');
      apply(ops.insertIntoBranch(docRef.current!, optionId, fresh));
      // writing a line ends picking, as insert() does: a picked row and an open box never mix (review)
      setSelected([]);
      setEdit(fresh.id);
    },
  };

  if (!doc || !stored) return <div class="page" />;
  const script = doc.scripts[si] ?? doc.scripts[0];
  /** Shows a row the game check pointed at: its script tab, selected, scrolled into the middle. */
  const jump = (at: Owner) => {
    flushEdit(); setEdit(null); setSheet(null);
    setSi(at.scriptIdx); setSelected(at.itemId ? [at.itemId] : []); anchor.current = at.itemId; lastKey.current = at.itemId;
    requestAnimationFrame(() => document.querySelector(`[data-id="${at.itemId}"]`)?.scrollIntoView({ block: 'center' }));
  };
  /** Opens the next line still to write (✎) after the one being edited or selected, wrapping to the first. */
  const toFrame = () => {
    const from = editingRef.current ?? selected[selected.length - 1] ?? lastKey.current;
    const before = docRef.current!;
    // the open line is saved first: an emptied ✎ line goes, and the next one is looked for after that (review)
    flushEdit();
    const d = docRef.current!;
    const still = !from || (from.startsWith('o:') ? ops.choiceOf(d, from.slice(2)) : ops.find(d, from));
    let to = still ? nextFrame(d, from) : null;
    if (!still) {
      // the line went: the next ✎ line after where it was, in the order from before it went (review)
      const left = frameSlots(d);
      const all = frameSlots(before).length;
      for (let k = from!, n = 0; !to && n <= all; n++) {
        const hit = nextFrame(before, k);
        if (!hit || hit.key === from) break;
        to = left.find(s => s.key === hit.key) ?? null;
        k = hit.key;
      }
      to ??= left[0] ?? null;
    }
    if (!to) return;
    setSelected([]); setSi(to.scriptIdx); setEdit(to.key);
    const at = to.key.startsWith('o:') ? `[data-option="${to.key.slice(2)}"]` : `[data-id="${to.key}"]`;
    requestAnimationFrame(() => document.querySelector(at)?.scrollIntoView({ block: 'center' }));
  };
  const frames = frameSlots(doc).length;
  const picked = selected.filter(x => ops.find(doc, x));
  const sel = picked.length === 1 ? ops.find(doc, picked[0]) : null;
  const selItem = sel ? sel.list[sel.index] : null;
  const ed = editing && !editing.startsWith('o:') ? ops.find(doc, editing) : null;
  const edItem = ed ? ed.list[ed.index] : null;
  const edOption = editing?.startsWith('o:') ? ops.choiceOf(doc, editing.slice(2)) : null;

  /**
   * "수정 완료": saves, then uploads the copy this editor saved over the server version it came from
   * and starts the publish. Nothing is sent unless that save landed: never a text another tab wrote
   * (review E-10). `over` writes over the version the user chose to replace after a conflict.
   */
  const finish = async (over?: { etag: string | null }) => {
    if (!api || sending) return;
    flushEdit();
    const saved = await saveNow();
    const sv = saver.current;
    if (!saved || !sv) {
      if (sv?.pending) toast('기기에 저장하지 못해 올리지 않았습니다. 잠시 뒤 다시 누르세요');
      else toast((await store.get(id))
        ? '다른 곳에서 바뀐 대본이라 올리지 않았습니다. 이 화면의 글은 판 기록에 남겼습니다'
        : '이 기기에서 지운 대본이라 올리지 않았습니다');
      return;
    }
    setSending(true);
    try {
      const r = await uploadDoc(store, api, id, settings, over, sv.written);
      if (r.kind === 'changed') {
        toast('그 사이 다른 곳에서 바뀐 대본이라 올리지 않았습니다. 목록에서 다시 여세요');
      } else if (r.kind === 'ok') {
        setLinkState((await getLink(store, id, api.server)) ?? null);
        try {
          await api.publish();
          noteAsked();
          const left = frameSlots(docRef.current!).length;
          toast(`서버에 올리고 게임 반영을 시작했습니다${left ? ` · ✎ ${left}줄 남음` : ''}`);
        } catch {
          toast('서버에 올렸지만 게임 반영을 시작하지 못했습니다. 목록에서 다시 반영하세요');
        }
      } else if (r.kind === 'check') {
        toast('게임이 읽지 못하는 줄이 있어 올리지 않았습니다');
        setSheet({ t: 'export' });
      } else if (r.kind === 'noName') {
        toast('대본 ID(영문 소문자·숫자·_)를 정해야 서버에 올릴 수 있습니다');
        setSheet({ t: 'info' });
      } else if (r.kind === 'dupId') {
        toast(`대본 ID ${r.id}이(가) 서버의 ${r.other}에 이미 있어 올리지 않았습니다. 둘 중 하나의 ID를 바꾸세요`);
      } else {
        setSheet({ t: 'conflict', name: r.name, current: r.current, linked: r.linked });
      }
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  /** After a conflict: the server's text becomes the doc (an undoable edit); the device text stays as a version. */
  const takeServerText = async (name: string, current: { etag: string; md: string }) => {
    const mine = docRef.current ? serialize(withTyped(docRef.current)) : null;
    setEdit(null);
    if (mine !== null && mine !== current.md) await store.addVersion({ docId: id, at: Date.now(), md: mine });
    const p = parse(current.md);
    fromFile(p);
    apply(p);
    if (!(await saveNow()) || !api) return; // the saver said what became of it
    const l = { server: api.server, name, etag: current.etag, base: current.md };
    if (!(await setLink(store, id, l))) {
      toast('대본 연결이 바뀌었습니다. 목록에서 다시 여세요');
      return;
    }
    setLinkState(l);
    toast('서버 대본을 받았습니다. 내 글은 판 기록에 남겼습니다');
  };

  const edited = useMemo(() => (doc && link ? serialize(doc) !== link.base : true), [doc, link]);

  const tool = (icon: IconName, label: string, run: () => void, cls = '') => (
    <button class={`tool ${cls}`} onMouseDown={e => e.preventDefault()} onClick={run}><Icon name={icon} />{label}</button>
  );

  return (
    <div class="page">
      <div class="bar">
        <button class="ib" aria-label="내 대본으로" onClick={() => { flushEdit(); void saveNow().then(() => go('#/')); }}><Icon name="back" /></button>
        <button class="title-btn" onClick={() => { flushEdit(); setSheet({ t: 'info' }); }} aria-label="대본 정보"><h1>{doc.title || stored.name || '제목 없음'}</h1></button>
        {frames > 0 && <button class="ib frames" aria-label={`다음 쓸 줄로 (✎ ${frames}줄 남음)`} onMouseDown={e => e.preventDefault()} onClick={toFrame}>✎{frames}</button>}
        <button class="ib" aria-label="되돌리기" disabled={!undo.current.length} onMouseDown={e => e.preventDefault()} onClick={() => {
          // an empty new line being written (empty in the doc and in its box) only goes, with no undo step
          // of its own; when the last step was the one that put it in, that step is spent too (review)
          const open = emptyOpen(docRef.current!);
          if (open?.fresh && !clean(live.current)) {
            const next = withoutFresh(docRef.current!, open.id);
            apply(next, false);
            setEdit(null);
            const top = undo.current[undo.current.length - 1];
            if (top && serialize(top) === serialize(next)) undo.current.pop();
            bump(x => x + 1);
            return;
          }
          settleBox();
          // a step that is the doc as it is would make a press that does nothing: passed over
          const now = serialize(docRef.current!);
          let prev = undo.current.pop();
          while (prev && serialize(prev) === now) prev = undo.current.pop();
          if (!prev) { bump(x => x + 1); return; }
          redo.current.push(docRef.current!);
          anchorOff(docRef.current!, prev);
          setSelected(s => s.filter(x => ops.find(prev, x)));
          docRef.current = prev; setDocState(prev); setEdit(null); bump(x => x + 1);
        }}><Icon name="undo" /></button>
        <button class="ib" aria-label="다시 하기" disabled={!redo.current.length} onMouseDown={e => e.preventDefault()} onClick={() => {
          // as on 되돌리기: what is typed is saved first, but an empty line from the file is left be (review)
          settleBox();
          const nxt = redo.current.pop();
          if (!nxt) { bump(x => x + 1); return; }
          undo.current.push(docRef.current!);
          anchorOff(docRef.current!, nxt);
          setSelected(s => s.filter(x => ops.find(nxt, x)));
          docRef.current = nxt; setDocState(nxt); setEdit(null); bump(x => x + 1);
        }}><Icon name="redo" /></button>
        <button class="ib" aria-label="미리보기" onClick={() => { flushEdit(); void saveNow().then(() => go(`#/doc/${id}/play/${si}`)); }}><Icon name="play" /></button>
        <button class="ib" aria-label="내보내기" onClick={() => { flushEdit(); setSheet({ t: 'export' }); }}><Icon name="share" /></button>
      </div>
      {doc.scripts.length > 1 && (
        <div class="tabs" role="tablist">
          {doc.scripts.map((s, k) => (
            <button key={k} role="tab" aria-selected={k === si} onClick={() => { flushEdit(); setSelected([]); setSi(k); }}>{s.scriptId ?? `대본 ${k + 1}`}</button>
          ))}
        </div>
      )}
      <div class={`rows${edItem || edOption ? ' strip-on' : ''}`} onClick={e => { if (e.target === e.currentTarget && selected.length) setSelected([]); }}>
        {script.items.length === 0 && <p class="empty">빈 대본입니다. 아래 버튼으로 첫 줄을 넣으세요.</p>}
        <Items items={script.items} ctx={ctx} />
      </div>

      <div class="tools">
        {(edItem || edOption) && (
          // while a line is open: change who says it, or drop it (spec 2026-12-31-script-editor-polish §3, §4.3)
          <div class="strip" role="toolbar" aria-label="이 줄">
            <div class="who-list">
            {edItem && (edItem.kind === 'speech' || edItem.kind === 'player' || edItem.kind === 'narration') && (
              <>
                {stripSpeakers(doc, si, edItem.id, settings).map(n => {
                  const on = edItem.kind === 'speech' && edItem.speaker === n;
                  const c = settings.cast.find(x => x.names.includes(n));
                  return <button key={n} class={`chip who${on ? ' on' : ''}`} style={c ? { '--c': c.color } : undefined} aria-pressed={on} aria-label={`${n}의 대사로`} onMouseDown={e => e.preventDefault()} onClick={() => retype('speech', n)}>{n}</button>;
                })}
                <button class={`chip who${edItem.kind === 'player' ? ' on' : ''}`} aria-pressed={edItem.kind === 'player'} aria-label="담당관 대사로" onMouseDown={e => e.preventDefault()} onClick={() => retype('player')}>🅄</button>
                <button class={`chip who${edItem.kind === 'narration' ? ' on' : ''}`} aria-pressed={edItem.kind === 'narration'} aria-label="지문으로" onMouseDown={e => e.preventDefault()} onClick={() => retype('narration')}>지문</button>
              </>
            )}
            </div>
            {(edItem || (edOption && edOption.options.length > 1)) && (
              <button class="chip del" onMouseDown={e => e.preventDefault()} onClick={dropEditing}><Icon name="trash" />{edOption ? '선택지 지우기' : '지우기'}</button>
            )}
          </div>
        )}
        <div class="tools-in">
          {picked.length > 1 ? (
            <>
              <span class="tool count-sel" aria-live="polite">{picked.length}줄</span>
              {tool('trash', '삭제', () => (picked.some(x => { const l = ops.find(doc, x); return l?.list[l.index].kind === 'choice'; }) ? setSheet({ t: 'delete', itemIds: picked }) : dropSelected(picked)), 'danger')}
              {tool('close', '선택 끝', () => setSelected([]))}
            </>
          ) : selItem ? (
            <>
              {tool('up', '위로', () => { flushEdit(); apply(ops.move(docRef.current!, selItem.id, -1)); })}
              {tool('down', '아래로', () => { flushEdit(); apply(ops.move(docRef.current!, selItem.id, 1)); })}
              {tool('copy', '복제', () => { flushEdit(); apply(ops.duplicate(docRef.current!, selItem.id)); })}
              {tool('trash', '삭제', () => (selItem.kind === 'choice' ? setSheet({ t: 'delete', itemIds: [selItem.id] }) : dropSelected([selItem.id])), 'danger')}
              {tool('eye', '여기서 보기', () => void saveNow().then(() => go(`#/doc/${id}/play/${si}/${positionOf(script.items, selItem.id) ?? ''}`)))}
              {tool('close', '선택 끝', () => setSelected([]))}
            </>
          ) : (
            <>
              {tool('speech', '대사', () => { flushEdit(); setSheet({ t: 'speaker', itemId: null }); })}
              {tool('hero', '🅄', () => insert(ops.blank('player')))}
              {tool('narr', '지문', () => insert(ops.blank('narration')))}
              {tool('scene', '배경', () => { flushEdit(); setEdit(null); setSheet({ t: 'directive', itemId: null, tag: '배경' }); })}
              {tool('cue', '지시', () => { flushEdit(); setEdit(null); setSheet({ t: 'kind' }); })}
              {tool('choice', '선택지', () => insert(ops.blank('choice')))}
              {api && (
                <button class="tool done" aria-label={edited ? '수정 완료 (임시 저장 있음)' : '수정 완료'} disabled={sending} onMouseDown={e => e.preventDefault()} onClick={() => void finish()}>
                  <Icon name="check" />{sending ? '올리는 중' : '수정 완료'}{edited && <span class="dot" />}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {sheet?.t === 'speaker' && (
        <SpeakerSheet
          doc={doc} settings={settings} isNew={sheet.itemId === null}
          onClose={() => setSheet(null)}
          onPick={(kind, speaker) => {
            setSheet(null);
            if (sheet.itemId === null) {
              insert(kind === 'speech' ? ({ ...ops.blank('speech'), speaker } as Item) : ops.blank(kind));
              return;
            }
            const loc = ops.find(doc, sheet.itemId);
            if (loc) apply(ops.replace(doc, sheet.itemId, convert(loc.list[loc.index], kind, speaker)));
          }}
        />
      )}
      {sheet?.t === 'kind' && (
        <KindSheet onClose={() => setSheet(null)} onPick={tag => {
          if (isPicked(tag)) { setSheet({ t: 'directive', itemId: null, tag }); return; }
          setSheet(null);
          insert({ ...ops.blank('direction'), tag } as Item);
        }} />
      )}
      {sheet?.t === 'directive' && (() => {
        const loc = sheet.itemId === null ? null : ops.find(doc, sheet.itemId);
        const it = loc?.list[loc.index];
        if (sheet.itemId !== null && (!it || it.kind !== 'direction')) return null;
        const row = it?.kind === 'direction' ? it : null;
        return <DirectiveSheet key={`${sheet.itemId}:${sheet.tag}`} tag={row ? row.tag : sheet.tag} value={row ? row.text : ''} isNew={!row} settings={settings}
          used={usedNow()} assets={assetState} onRefresh={() => void refreshAssets(true)}
          onClose={() => setSheet(null)}
          onRemove={row ? () => { setSheet(null); removeFromSheet(row.id); } : undefined}
          onApply={(tag, text) => {
            setSheet(null);
            if (row) apply(ops.update(doc, row.id, { tag, text } as Partial<Item>));
            else insert({ ...ops.blank('direction'), tag, text } as Item, false);
          }} />;
      })()}
      {sheet?.t === 'choice' && (() => {
        const loc = ops.find(doc, sheet.choiceId);
        const c = loc?.list[loc.index] as Choice | undefined;
        if (!c) return null;
        return <ChoiceSheet c={c} onClose={() => setSheet(null)}
          onTitle={typed => {
            // a * would close the head line's bold early, and the choice would not be read as one again
            const title = typed.replace(/\*/g, '').trim();
            if (title) apply(ops.updateChoice(doc, c.id, { title: title.startsWith('선택지') ? title : `선택지 ${title}` }));
          }}
          onJoin={join => apply(ops.updateChoice(doc, c.id, { join }))}
          onAdd={() => apply(ops.addOption(doc, c.id))}
          onDelete={() => { setSheet({ t: 'delete', itemIds: [c.id] }); }} />;
      })()}
      {sheet?.t === 'effects' && (() => {
        const c = ops.choiceOf(doc, sheet.optionId);
        const o = c?.options.find(x => x.id === sheet.optionId);
        if (!c || !o) return null;
        return <EffectsSheet value={o.effects} settings={settings} canRemove={c.options.length > 1} onClose={() => setSheet(null)}
          onSave={effects => { setSheet(null); apply(ops.updateOption(doc, o.id, { effects })); }}
          onRemove={() => { setSheet(null); apply(ops.removeOption(doc, o.id)); }} />;
      })()}
      {sheet?.t === 'delete' && (
        <Confirm title={sheet.itemIds.length > 1 ? `${sheet.itemIds.length}줄 지우기` : '선택지 지우기'} sub="선택지와 그 갈래의 줄이 모두 지워집니다. 되돌리기로 살릴 수 있습니다." yes="지우기" danger
          onClose={() => setSheet(null)} onYes={() => dropSelected(sheet.itemIds)} />
      )}
      {sheet?.t === 'info' && (
        <InfoSheet doc={doc} si={si} store={store} id={id} onServer={!!api && !!link} onClose={() => setSheet(null)}
          onHeader={text => apply(si === 0 ? setHeader(doc, text) : setHeading(doc, si, text))}
          onRestore={(v: Version) => { setSheet(null); const p = parse(v.md); fromFile(p); apply(p); toast('그 판으로 되돌렸습니다'); }}
          onDelete={async () => { dropSaver(id); await store.remove(id); storedRef.current = null; go('#/'); toast('대본을 지웠습니다'); }} />
      )}
      {sheet?.t === 'conflict' && (
        <Sheet
          title={sheet.current ? (sheet.linked ? '서버 대본이 먼저 바뀌었습니다' : '서버에 같은 이름의 대본이 있습니다') : '서버에서 지워진 대본입니다'}
          sub={sheet.current
            ? `${sheet.name}을(를) ${sheet.linked ? '다른 곳에서 고쳐 올렸습니다' : '이미 누가 올렸습니다'}. 어느 쪽을 남길지 고르세요. 서버 것을 받으면 내 글은 판 기록에 남습니다.`
            : `${sheet.name}이(가) 서버에 없습니다. 다시 올리면 서버에 새로 만듭니다.`}
          onClose={() => setSheet(null)}>
          <div class="acts">
            <button class="btn quiet" onClick={() => setSheet(null)}>취소</button>
            {sheet.current && <button class="btn secondary" onClick={() => { const c = sheet.current!; setSheet(null); void takeServerText(sheet.name, c); }}>서버 것 받기</button>}
            <button class={`btn ${sheet.current ? 'danger' : 'primary'}`} onClick={() => { const etag = sheet.current?.etag ?? null; setSheet(null); void finish({ etag }); }}>
              {sheet.current ? '내 것으로 덮어쓰기' : '다시 올리기'}
            </button>
          </div>
        </Sheet>
      )}
      {sheet?.t === 'export' && <ExportSheet doc={doc} name={stored.name} settings={settings} onClose={() => setSheet(null)} onJump={jump} />}
    </div>
  );
}

function SpeakerSheet({ doc, settings, isNew, onPick, onClose }: { doc: ScriptDoc; settings: Settings; isNew: boolean; onPick: (k: 'speech' | 'player' | 'narration', speaker?: string) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const cast = settings.cast.map(c => ({ name: c.names[0], color: c.color }));
  const others = speakersIn(doc).filter(n => !settings.cast.some(c => c.names.includes(n)));
  return (
    <Sheet title={isNew ? '누구의 대사인가요' : '화자 바꾸기'} onClose={onClose}>
      <div class="grid">
        {cast.map(c => <button key={c.name} class="tag plate pick" style={{ '--c': c.color }} onClick={() => onPick('speech', c.name)}>{c.name}</button>)}
        {others.map(n => <button key={n} class="btn secondary pick" onClick={() => onPick('speech', n)}>{n}</button>)}
      </div>
      {!isNew && (
        <div class="grid">
          <button class="btn secondary" onClick={() => onPick('player')}>🅄 담당관</button>
          <button class="btn secondary" onClick={() => onPick('narration')}>지문</button>
        </div>
      )}
      <label for="new-speaker">다른 이름</label>
      <div style="display:flex;gap:8px">
        <input id="new-speaker" value={name} onInput={e => setName(e.currentTarget.value)} placeholder="예: 오 지부장" />
        <button class="btn primary" disabled={!name.trim() || name.includes('*')} onClick={() => onPick('speech', name.trim())}>적용</button>
      </div>
    </Sheet>
  );
}

function ChoiceSheet({ c, onTitle, onJoin, onAdd, onDelete, onClose }: { c: Choice; onTitle: (t: string) => void; onJoin: (j: boolean) => void; onAdd: () => void; onDelete: () => void; onClose: () => void }) {
  const [title, setTitle] = useState(c.title);
  return (
    <Sheet title="선택지" onClose={() => { if (title.trim() && title !== c.title) onTitle(title.trim()); onClose(); }}>
      <label for="choice-title">머리글 (md의 굵은 글씨)</label>
      <input id="choice-title" value={title} onInput={e => setTitle(e.currentTarget.value)} onBlur={() => title.trim() && title !== c.title && onTitle(title.trim())} />
      <label style="display:flex;align-items:center;gap:10px;font-size:15px;color:inherit">
        <input type="checkbox" style="width:22px;height:22px" checked={c.join} onChange={e => onJoin(e.currentTarget.checked)} />
        갈래가 끝나면 합류해서 이어 가기
      </label>
      <div class="acts">
        <button class="btn danger" onClick={onDelete}>선택지 지우기</button>
        <button class="btn secondary" onClick={onAdd} disabled={c.options.length >= 3}>선택지 하나 더</button>
      </div>
      {c.options.length >= 3 && <p class="sub" style="margin-top:8px">게임은 선택지를 3개까지 보여 줍니다.</p>}
    </Sheet>
  );
}

function EffectsSheet({ value, settings, canRemove, onSave, onRemove, onClose }: { value: string | null; settings: Settings; canRemove: boolean; onSave: (v: string | null) => void; onRemove: () => void; onClose: () => void }) {
  const [v, setV] = useState(value ?? '');
  const fx = parseEffects(v || null);
  const add = (piece: string) => setV(cur => (cur.trim() ? `${cur.trim()}, ${piece}` : piece));
  return (
    <Sheet title="선택 효과" sub="화살표(→) 뒤에 적히는 글입니다. 예: 이준 호감도 +1, 플래그 ch1_brave" onClose={onClose}>
      <input value={v} onInput={e => setV(e.currentTarget.value)} aria-label="효과" />
      <div class="grid" style="margin-top:10px">
        {settings.cast.map(c => (
          <span key={c.charId} style="display:inline-flex;gap:4px">
            <button class="chip" onClick={() => add(`${c.names[0]} 호감도 +1`)}>{c.names[0]} +1</button>
            <button class="chip" onClick={() => add(`${c.names[0]} 호감도 -1`)}>−1</button>
          </span>
        ))}
      </div>
      {fx.rest.length > 0 && <p class="sub">게임용으로 읽지 못하는 부분: {fx.rest.join(', ')}</p>}
      <div class="acts">
        {canRemove && <button class="btn danger" onClick={onRemove}>이 선택지 지우기</button>}
        <button class="btn quiet" onClick={() => onSave(null)}>효과 없음</button>
        <button class="btn primary" onClick={() => onSave(v.trim() || null)}>저장</button>
      </div>
    </Sheet>
  );
}

function InfoSheet({ doc, si, store, id, onServer, onHeader, onRestore, onDelete, onClose }: { doc: ScriptDoc; si: number; store: Store; id: string; onServer: boolean; onHeader: (t: string) => void; onRestore: (v: Version) => void; onDelete: () => void; onClose: () => void }) {
  const initial = si === 0 ? doc.header.join('\n') : doc.scripts[si].heading ?? '';
  const [text, setText] = useState(initial);
  const [versions, setVersions] = useState<Version[]>([]);
  const [askDelete, setAskDelete] = useState(false);
  useEffect(() => { void store.versions(id).then(setVersions); }, [id]);
  const fmt = useMemo(() => new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }), []);
  if (askDelete) return <Confirm title="대본 지우기" sub={`이 기기에서 대본과 저장된 판이 모두 지워집니다. 되돌릴 수 없습니다.${onServer ? ' 서버 대본은 건드리지 않습니다. 서버에서 지우려면 목록의 휴지통을 누르세요.' : ''}`} yes="지우기" danger onYes={onDelete} onClose={() => setAskDelete(false)} />;
  return (
    <Sheet title={si === 0 ? '대본 정보' : '이 대본의 제목 줄'} sub={si === 0 ? '제목(#), 스크립트 ID 같은 머리말을 md 그대로 고칩니다.' : '## 이름 (`id`) 모양으로 씁니다.'} onClose={() => { if (text !== initial) onHeader(text); onClose(); }}>
      <textarea rows={si === 0 ? 6 : 2} value={text} onInput={e => setText(e.currentTarget.value)} aria-label="머리말" style="font-size:16px" />
      <div class="acts">
        <button class="btn primary" disabled={text === initial} onClick={() => { onHeader(text); onClose(); }}>머리말 저장</button>
      </div>
      <section>
        <h3>저장된 판</h3>
        <p class="sub" style="margin:0 0 8px">대본을 열 때마다 그때 내용이 남습니다(최근 10개).</p>
        {versions.map(v => (
          <div key={v.at} style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 0">
            <span>{fmt.format(v.at)}</span>
            <button class="btn quiet" onClick={() => onRestore(v)}>이 판으로 되돌리기</button>
          </div>
        ))}
      </section>
      <section>
        <button class="btn danger" onClick={() => setAskDelete(true)}>대본 지우기</button>
      </section>
    </Sheet>
  );
}
