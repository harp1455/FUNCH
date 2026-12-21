// What the device's copies have to do with the server's scripts (spec 2026-12-21-script-server-design
// §6–7). A doc opened from the server keeps a link: the file name, the server version it came from
// (etag) and the text it had then (base). The doc's own text is the temporary save; uploading
// writes it over that version only, so an edit made on another device is never written over unasked.
import { checkForGame, type GameCheck } from '../core/gameCheck';
import { parse } from '../core/parse';
import type { Settings } from '../core/settings';
import { linkKey, type Store, type StoredDoc } from '../store/store';
import { SCRIPT_NAME, type RemoteScript, type ServerApi } from './client';

export type Link = { name: string; etag: string; base: string };

/**
 * synced = same as the server; edited = temporary save not uploaded; behind = changed on the server
 * only; both = changed on both; new = on the server, not on this device; gone = deleted on the server.
 */
export type SyncState = 'synced' | 'edited' | 'behind' | 'both' | 'new' | 'gone';

export type SyncRow = { name: string; state: SyncState; remote: RemoteScript | null; docId: string | null; title: string };

export async function getLink(store: Store, docId: string): Promise<Link | undefined> {
  return store.kvGet<Link>(linkKey(docId));
}

export function setLink(store: Store, docId: string, link: Link | undefined): Promise<void> {
  return store.kvPut(linkKey(docId), link);
}

/** Every doc's link, by doc id. */
export async function allLinks(store: Store): Promise<Map<string, Link>> {
  const out = new Map<string, Link>();
  for (const [k, v] of await store.kvEntries<Link>('link:')) out.set(k.slice('link:'.length), v);
  return out;
}

/** The state of a linked doc against the server's file (null: none of that name). */
export function stateOf(md: string, link: Link, remote: RemoteScript | null): SyncState {
  if (!remote) return 'gone';
  const edited = md !== link.base, behind = remote.etag !== link.etag;
  return edited ? (behind ? 'both' : 'edited') : behind ? 'behind' : 'synced';
}

/**
 * One row per server file (name order), then the linked docs whose file is gone. Docs with no
 * link are not rows: they are this device's own.
 */
export function syncRows(remote: RemoteScript[], docs: Pick<StoredDoc, 'id' | 'md' | 'name'>[], links: Map<string, Link>): SyncRow[] {
  const byName = new Map<string, Pick<StoredDoc, 'id' | 'md' | 'name'>>();
  for (const d of docs) {
    const l = links.get(d.id);
    if (l && !byName.has(l.name)) byName.set(l.name, d);
  }
  const rows: SyncRow[] = [...remote].sort((a, b) => (a.name < b.name ? -1 : 1)).map(r => {
    const d = byName.get(r.name);
    return d
      ? { name: r.name, state: stateOf(d.md, links.get(d.id)!, r), remote: r, docId: d.id, title: d.name }
      : { name: r.name, state: 'new', remote: r, docId: null, title: r.name.replace(/\.md$/, '') };
  });
  const there = new Set(remote.map(r => r.name));
  for (const [name, d] of byName) if (!there.has(name)) rows.push({ name, state: 'gone', remote: null, docId: d.id, title: d.name });
  return rows;
}

/** The server file name a doc gets on its first upload: its first script id + `.md`, or null. */
export function nameFor(md: string): string | null {
  const id = parse(md).scripts[0]?.scriptId;
  const name = id ? `${id}.md` : null;
  return name && SCRIPT_NAME.test(name) ? name : null;
}

/**
 * Opens server file `name` on this device and returns the doc id: a new doc when none is linked to
 * it; the linked doc brought up to the server's text when it has no temporary save; the linked
 * doc as it is when it has one (uploading it then shows the conflict).
 */
export async function openRemote(store: Store, api: ServerApi, name: string, now = Date.now()): Promise<string> {
  const links = await allLinks(store);
  const docId = [...links].find(([, l]) => l.name === name)?.[0];
  const d = docId ? await store.get(docId) : undefined;
  if (docId && d) {
    const link = links.get(docId)!;
    if (d.md !== link.base) return docId;
    const cur = await api.get(name);
    if (cur.etag !== link.etag || cur.md !== d.md) {
      await store.put({ ...d, md: cur.md, name: parse(cur.md).title || d.name, updatedAt: now });
      await setLink(store, docId, { name, etag: cur.etag, base: cur.md });
    }
    return docId;
  }
  const cur = await api.get(name);
  const id = globalThis.crypto?.randomUUID?.() ?? `${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  await store.put({ id, name: parse(cur.md).title || name.replace(/\.md$/, ''), md: cur.md, createdAt: now, updatedAt: now });
  await setLink(store, id, { name, etag: cur.etag, base: cur.md });
  return id;
}

/** ok = written; check = the game would not read it; noName = no script id to name the file by; conflict = the server holds another version. */
export type UploadResult =
  | { kind: 'ok'; name: string }
  | { kind: 'check'; check: Extract<GameCheck, { ok: false }> }
  | { kind: 'noName' }
  | { kind: 'conflict'; name: string; current: { etag: string; md: string } | null; linked: boolean };

/**
 * Uploads a doc's text as the store holds it, over the server version it is linked to (a doc with
 * no link: only when no file has its name). Nothing is sent when the game would not read it.
 * `over` writes over that version instead (the user chose to keep theirs after a conflict).
 */
export async function uploadDoc(store: Store, api: ServerApi, docId: string, settings: Settings, over?: { etag: string | null }): Promise<UploadResult> {
  const d = await store.get(docId);
  if (!d) throw new Error('대본을 찾을 수 없습니다');
  const check = checkForGame(parse(d.md), settings);
  if (!check.ok) return { kind: 'check', check };
  const link = await getLink(store, docId);
  const name = link?.name ?? nameFor(d.md);
  if (!name) return { kind: 'noName' };
  const r = await api.put(name, d.md, over ? over.etag : link?.etag ?? null);
  if (!r.ok) return { kind: 'conflict', name, current: r.current, linked: !!link };
  await setLink(store, docId, { name, etag: r.etag, base: d.md });
  return { kind: 'ok', name };
}

/**
 * Takes the server's text for a doc after a conflict: the doc's own text is kept as a version, the
 * doc becomes the server's text and is linked to that version.
 */
export async function takeServer(store: Store, docId: string, name: string, current: { etag: string; md: string }, now = Date.now()): Promise<void> {
  const d = await store.get(docId);
  if (!d) return;
  if (d.md !== current.md) await store.addVersion({ docId, at: now, md: d.md });
  await store.put({ ...d, md: current.md, name: parse(current.md).title || d.name, updatedAt: now });
  await setLink(store, docId, { name, etag: current.etag, base: current.md });
}

export type BatchResult = { uploaded: string[]; blocked: { docId: string; title: string; why: 'check' | 'noName' | 'conflict' | 'error' }[]; published: boolean };

/**
 * Uploads several docs, then starts one publish when at least one went up ("모두 올리기").
 * A publish that fails to start leaves `published` false; the uploads stay.
 */
export async function uploadAll(store: Store, api: ServerApi, docIds: string[], settings: Settings): Promise<BatchResult> {
  const out: BatchResult = { uploaded: [], blocked: [], published: false };
  for (const id of docIds) {
    const title = (await store.get(id))?.name ?? id;
    let r: UploadResult;
    try {
      r = await uploadDoc(store, api, id, settings);
    } catch {
      out.blocked.push({ docId: id, title, why: 'error' });
      continue;
    }
    if (r.kind === 'ok') out.uploaded.push(r.name);
    else out.blocked.push({ docId: id, title, why: r.kind });
  }
  if (out.uploaded.length > 0) {
    try {
      await api.publish();
      out.published = true;
    } catch { /* shown by the caller as not published */ }
  }
  return out;
}
