// What the device's copies have to do with the server's scripts (spec 2026-12-21-script-server-design
// §6–7). A doc opened from the server keeps a link: the file name, the server version it came from
// (etag) and the text it had then (base). The doc's own text is the temporary save; uploading
// writes it over that version only, so an edit made on another device is never written over unasked.
// Links are kept per server (review E-11), and a doc is written together with its link, over what
// was read before the server answered (E-09).
import { checkForGame, type GameCheck } from '../core/gameCheck';
import { PLACEHOLDER_ID } from '../core/docs';
import { parse } from '../core/parse';
import type { Settings } from '../core/settings';
import { scriptIdsOf } from '../vendor/game/scriptMd';
import { linkKey, type Link, type Store, type StoredDoc } from '../store/store';
import { SCRIPT_NAME, ServerError, type RemoteScript, type ServerApi } from './client';

export type { Link };

/**
 * synced = same as the server; edited = temporary save not uploaded; behind = changed on the server
 * only; both = changed on both; new = on the server, not on this device; gone = deleted on the server.
 */
export type SyncState = 'synced' | 'edited' | 'behind' | 'both' | 'new' | 'gone';

export type SyncRow = { name: string; state: SyncState; remote: RemoteScript | null; docId: string | null; title: string };

/** A doc's link; with `server`, only a link to that server. */
export async function getLink(store: Store, docId: string, server?: string): Promise<Link | undefined> {
  const l = await store.kvGet<Link>(linkKey(docId));
  return l && (server === undefined || l.server === server) ? l : undefined;
}

/** Keep a doc linked only while it still exists on the device. */
export async function setLink(store: Store, docId: string, link: Link | undefined): Promise<boolean> {
  return (await store.updateLink(docId, link, await getLink(store, docId))) === 'ok';
}

/** Every doc's link, by doc id; with `server`, only the links to that server. */
export async function allLinks(store: Store, server?: string): Promise<Map<string, Link>> {
  const out = new Map<string, Link>();
  for (const [k, v] of await store.kvEntries<Link>('link:')) {
    if (server === undefined || v.server === server) out.set(k.slice('link:'.length), v);
  }
  return out;
}

/**
 * Ties links made before servers were told apart (no `server`) to this server, but only where this
 * server holds the very version the link names (same name and etag): anything else stays a
 * device-only doc until the user uploads or opens it again. Returns how many were tied.
 */
export async function adoptLinks(store: Store, server: string, remote: RemoteScript[]): Promise<number> {
  const here = new Map(remote.map(r => [r.name, r.etag]));
  let n = 0;
  for (const [docId, l] of await allLinks(store)) {
    if (l.server !== undefined || here.get(l.name) !== l.etag) continue;
    const d = await store.get(docId);
    if (d && (await store.putLinked(d, { ...l, server }, d, l)) === 'ok') n++;
  }
  return n;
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

/**
 * The server file name a doc gets on its first upload: its first script id + `.md`, or null. The id
 * a new doc starts with (PLACEHOLDER_ID) is no name: every new doc has it, so the second one
 * uploaded would meet the first one's file and offer to write over it.
 */
export function nameFor(md: string): string | null {
  const id = parse(md).scripts[0]?.scriptId;
  if (id === PLACEHOLDER_ID) return null;
  const name = id ? `${id}.md` : null;
  return name && SCRIPT_NAME.test(name) ? name : null;
}

/**
 * Opens server file `name` on this device and returns the doc id: a new doc when none is linked to
 * it; the linked doc brought up to the server's text when it has no temporary save; the linked
 * doc as it is when it has one (uploading it then shows the conflict). The server's text is written
 * only over what was read before asking (review E-09): an edit saved meanwhile stays, and a doc
 * deleted meanwhile stays deleted (this throws).
 */
export async function openRemote(store: Store, api: ServerApi, name: string, now = Date.now()): Promise<string> {
  for (let tries = 0; tries < 3; tries++) {
    const links = await allLinks(store, api.server);
    const docId = [...links].find(([, l]) => l.name === name)?.[0];
    const d = docId ? await store.get(docId) : undefined;
    if (docId && !d) {
      await store.updateLink(docId, undefined, links.get(docId));
      continue;
    }
    if (docId && d) {
      const link = links.get(docId)!;
      if (d.md !== link.base) return docId;
      const cur = await api.get(name);
      if (cur.etag === link.etag && cur.md === d.md) return docId;
      const r = await store.putLinked(
        { ...d, md: cur.md, name: parse(cur.md).title || d.name, updatedAt: now },
        { server: api.server, name, etag: cur.etag, base: cur.md }, d, link);
      if (r === 'gone') throw new Error('그 사이 이 기기에서 지운 대본입니다. 다시 누르면 새로 받습니다');
      return docId; // 'conflict': saved meanwhile, so it now has a temporary save to keep
    }
    const cur = await api.get(name);
    const id = globalThis.crypto?.randomUUID?.() ?? `${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const doc = { id, name: parse(cur.md).title || name.replace(/\.md$/, ''), md: cur.md, createdAt: now, updatedAt: now };
    if ((await store.putLinked(doc, { server: api.server, name, etag: cur.etag, base: cur.md }, undefined, undefined)) === 'ok') return id;
    // another tab brought the same file in meanwhile: open that doc
  }
  throw new Error('대본을 여는 동안 이 기기에서 계속 바뀌었습니다. 다시 누르세요');
}

/**
 * ok = written; check = the game would not read it; noName = no script id to name the file by;
 * dupId = another file of the server already holds one of its script ids;
 * changed = the store no longer holds the copy given to send; conflict = the server holds another version.
 */
export type UploadResult =
  | { kind: 'ok'; name: string }
  | { kind: 'changed' }
  | { kind: 'check'; check: Extract<GameCheck, { ok: false }> }
  | { kind: 'noName' }
  | { kind: 'dupId'; id: string; other: string }
  | { kind: 'conflict'; name: string; current: { etag: string; md: string } | null; linked: boolean };

/**
 * The first of `ids` that another file of the server (not `name`) holds, with that file's name; null
 * when none does. The publish stops on two files with one script id (src/core/uploadScripts.ts in the
 * game), and then no content at all reaches the game.
 */
async function heldElsewhere(api: ServerApi, name: string, ids: string[]): Promise<{ id: string; other: string } | null> {
  if (ids.length === 0) return null;
  const others = (await api.list()).filter(r => r.name !== name);
  const found = await Promise.all(others.map(async r => {
    try {
      const held = new Set(scriptIdsOf((await api.get(r.name)).md));
      const id = ids.find(x => held.has(x));
      return id === undefined ? null : { id, other: r.name };
    } catch (e) {
      if (e instanceof ServerError && e.status === 404) return null; // deleted meanwhile
      throw e;
    }
  }));
  return found.find(x => x !== null) ?? null;
}

/**
 * Uploads a doc's text as the store holds it, over the version of this server it is linked to (a
 * doc with no link here: only when no file has its name). Nothing is sent when the game would not
 * read it, or when an id it brings in (one the linked version did not have) is in another file of the
 * server. `over` writes over that version instead (the user chose to keep theirs after a conflict).
 * `sent` is the exact copy an editor saved: it is sent only while the store still holds it, never a
 * newer text another tab wrote meanwhile (review E-10).
 */
export async function uploadDoc(store: Store, api: ServerApi, docId: string, settings: Settings, over?: { etag: string | null }, sent?: StoredDoc): Promise<UploadResult> {
  const d = await store.get(docId);
  if (sent && !(d && d.md === sent.md && d.name === sent.name && d.updatedAt === sent.updatedAt)) return { kind: 'changed' };
  if (!d) throw new Error('대본을 찾을 수 없습니다');
  const check = checkForGame(parse(d.md), settings);
  if (!check.ok) return { kind: 'check', check };
  const previous = await getLink(store, docId);
  const link = previous?.server === api.server ? previous : undefined;
  const name = link?.name ?? nameFor(d.md);
  if (!name) return { kind: 'noName' };
  const had = new Set(link ? scriptIdsOf(link.base) : []);
  const clash = await heldElsewhere(api, name, check.scripts.map(s => s.id).filter(id => !had.has(id)));
  if (clash) return { kind: 'dupId', ...clash };
  const r = await api.put(name, d.md, over ? over.etag : link?.etag ?? null);
  if (!r.ok) return { kind: 'conflict', name, current: r.current, linked: !!link };
  // PUT succeeded even if another tab deleted the doc, edited it or downloaded a newer version.
  // Never resurrect it or overwrite a newer link. Keep later local edits relative to the text sent.
  await store.updateLink(docId, { server: api.server, name, etag: r.etag, base: d.md }, previous);
  return { kind: 'ok', name };
}

/**
 * Takes the server's text for a doc after a conflict: the doc's own text is kept as a version, the
 * doc becomes the server's text and is linked to that version.
 */
export async function takeServer(store: Store, docId: string, server: string, name: string, current: { etag: string; md: string }, now = Date.now()): Promise<void> {
  const d = await store.get(docId);
  if (!d) return;
  if (d.md !== current.md) await store.addVersion({ docId, at: now, md: d.md });
  await store.putLinked({ ...d, md: current.md, name: parse(current.md).title || d.name, updatedAt: now },
    { server, name, etag: current.etag, base: current.md }, d, await getLink(store, docId));
}

/** ok = deleted, its text is in doc `docId`; changed = the server holds another version; gone = it was not there any more. */
export type DeleteResult = { kind: 'ok'; docId: string } | { kind: 'changed' } | { kind: 'gone' };

/**
 * Deletes version `etag` of server file `name` (the version the list showed; any other stays). The
 * text is on this device before the server is asked: in the doc linked to the file (a new one if it
 * was never opened here), or among that doc's versions when the doc has a temporary save. The doc is
 * then a doc of this device only, so uploading it puts the script back. Throws when the device or the
 * server fails; nothing is deleted then.
 */
export async function deleteRemote(store: Store, api: ServerApi, name: string, etag: string, now = Date.now()): Promise<DeleteResult> {
  let cur: { etag: string; md: string };
  try {
    cur = await api.get(name);
  } catch (e) {
    if (e instanceof ServerError && e.status === 404) return { kind: 'gone' };
    throw e;
  }
  if (cur.etag !== etag) return { kind: 'changed' };
  const docId = await openRemote(store, api, name, now);
  const d = await store.get(docId);
  if (!d) throw new Error('그 사이 이 기기에서 지운 대본입니다. 다시 누르세요');
  if (d.md !== cur.md) await store.addVersion({ docId, at: now, md: cur.md });
  // A different tab can recreate this file while the DELETE response is in flight.
  const links = await allLinks(store, api.server);
  if (!(await api.remove(name, etag)).ok) return { kind: 'changed' };
  for (const [id, l] of links) if (l.name === name) await store.updateLink(id, undefined, l);
  return { kind: 'ok', docId };
}

export type BatchResult = { uploaded: string[]; blocked: { docId: string; title: string; why: Exclude<UploadResult['kind'], 'ok'> | 'error' }[]; published: boolean };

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
