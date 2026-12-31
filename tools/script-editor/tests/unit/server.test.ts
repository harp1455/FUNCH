// The script server client and the device <-> server sync (spec 2026-12-21-script-server-design §4, §6–7).
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadConn, saveConn, serverApi, serverUrl, ServerError, type RemoteScript, type ServerApi } from '../../src/server/client';
import { adoptLinks, allLinks, deleteRemote, getLink, nameFor, openRemote, setLink, stateOf, syncRows, takeServer, uploadAll, uploadDoc } from '../../src/server/sync';
import { newDocMarkdown } from '../../src/core/docs';
import type { PublishRun } from '../../src/server/client';
import { GIVE_UP_MS, lastAsked, noteAsked, noteRun, publishing, resetPublishWatch } from '../../src/server/publishWatch';
import { DEFAULT_SETTINGS } from '../../src/core/settings';
import { ASSETS_FRESH_MS, keptAssets, serverAssets } from '../../src/server/assets';
import { makeBackup } from '../../src/store/backup';
import { linkKey, openStore, type Store } from '../../src/store/store';

const md = (id: string, line = '지문.') => `# 시험 「${id}」\n\n- 스크립트 ID: \`${id}\`\n\n---\n\n${line}\n[장면 끝]\n`;

/** An in-memory script server with the Worker's rules (etag check, create only when absent). */
class FakeServer implements ServerApi {
  constructor(readonly server = 'https://a.test') {}
  /** Runs while a GET is on its way back, as another tab could. */
  onGet: (() => Promise<void>) | null = null;
  files = new Map<string, { etag: string; md: string }>();
  puts: { name: string; base: string | null }[] = [];
  publishes = 0;
  down = false;
  private n = 0;
  seed(name: string, text: string) { const f = { etag: `e${++this.n}`, md: text }; this.files.set(name, f); return f; }
  async list(): Promise<RemoteScript[]> {
    if (this.down) throw new ServerError(0, 'down');
    return [...this.files].map(([name, f]) => ({ name, etag: f.etag, size: f.md.length, uploaded: 1 }));
  }
  async get(name: string) {
    const f = this.files.get(name);
    if (!f) throw new ServerError(404, 'missing');
    const answer = { ...f };
    if (this.onGet) { const run = this.onGet; this.onGet = null; await run(); }
    return answer;
  }
  async put(name: string, text: string, base: string | null) {
    if (this.down) throw new ServerError(0, 'down');
    this.puts.push({ name, base });
    const cur = this.files.get(name);
    if (base === null ? cur : !cur || cur.etag !== base) return { ok: false as const, current: cur ? { ...cur } : null };
    return { ok: true as const, etag: this.seed(name, text).etag };
  }
  /** Runs just before a delete is checked, as another device's upload could. */
  onRemove: (() => void) | null = null;
  removes: { name: string; base: string }[] = [];
  async remove(name: string, base: string) {
    this.onRemove?.();
    this.removes.push({ name, base });
    const cur = this.files.get(name);
    if (cur && cur.etag !== base) return { ok: false as const };
    this.files.delete(name);
    return { ok: true as const };
  }
  art: string[] = [];
  sound: string[] = [];
  assetCalls = 0;
  async assets() {
    this.assetCalls++;
    if (this.down) throw new ServerError(0, 'down');
    return { art: [...this.art], sound: [...this.sound] };
  }
  async publish() { this.publishes++; }
  async status() { return null; }
}

let n = 0;
let store: Store;
let server: FakeServer;
beforeEach(async () => {
  store = await openStore(`server-test-${++n}`);
  server = new FakeServer();
});

describe('serverUrl', () => {
  it('adds https and drops the trailing slash, and refuses plain http away from this machine', () => {
    expect(serverUrl(' funch-scripts.abc.workers.dev/ ')).toBe('https://funch-scripts.abc.workers.dev');
    expect(serverUrl('https://x.example/api/')).toBe('https://x.example/api');
    expect(serverUrl('http://localhost:8787')).toBe('http://localhost:8787');
    expect(serverUrl('http://x.example')).toBeNull();
    expect(serverUrl('')).toBeNull();
    expect(serverUrl('://')).toBeNull();
  });
});

describe('serverApi', () => {
  const conn = { url: 'https://s.example', key: 'k'.repeat(40) };
  type Call = { url: string; init: RequestInit };
  const fake = (calls: Call[], res: () => Response) => (async (url: string, init: RequestInit) => { calls.push({ url, init }); return res(); }) as unknown as typeof fetch;

  it('sends the editor key and reads the server answers', async () => {
    const calls: Call[] = [];
    const api = serverApi(conn, fake(calls, () => Response.json({ scripts: [{ name: 'a.md', etag: 'e1', size: 3, uploaded: 5 }] })));
    expect(await api.list()).toEqual([{ name: 'a.md', etag: 'e1', size: 3, uploaded: 5 }]);
    expect(calls[0].url).toBe('https://s.example/scripts');
    expect(new Headers(calls[0].init.headers).get('Authorization')).toBe(`Bearer ${conn.key}`);
  });

  it('sends the text with the version it is based on, and reads a conflict', async () => {
    const calls: Call[] = [];
    const api = serverApi(conn, fake(calls, () => Response.json({ error: 'conflict', current: { etag: 'e2', md: '서버 판' } }, { status: 409 })));
    expect(await api.put('a.md', '내 판', 'e1')).toEqual({ ok: false, current: { etag: 'e2', md: '서버 판' } });
    expect(calls[0].init.method).toBe('PUT');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ md: '내 판', base: 'e1' });
  });

  it('deletes with the version it is based on; a file already gone counts as deleted', async () => {
    const calls: Call[] = [];
    const answer = (status: number) => serverApi(conn, fake(calls, () => Response.json({}, { status })));
    expect(await answer(200).remove('a.md', 'e/1&x')).toEqual({ ok: true });
    expect(calls[0].url).toBe(`${conn.url}/scripts/a.md?base=e%2F1%26x`);
    expect(calls[0].init.method).toBe('DELETE');
    expect(await answer(404).remove('a.md', 'e1')).toEqual({ ok: true });
    expect(await answer(409).remove('a.md', 'e1')).toEqual({ ok: false });
    await expect(answer(500).remove('a.md', 'e1')).rejects.toThrow('HTTP 500');
  });

  it('turns a refused key, a daily limit and no network into messages for the user', async () => {
    await expect(serverApi(conn, fake([], () => new Response('', { status: 401 }))).list()).rejects.toThrow('편집 열쇠가 맞지 않습니다');
    await expect(serverApi(conn, fake([], () => new Response('', { status: 429 }))).list()).rejects.toThrow('오전 9시');
    const offline = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    await expect(serverApi(conn, offline).list()).rejects.toMatchObject({ status: 0 });
  });
});

describe('connection', () => {
  it('is kept on the device but never in a backup file', async () => {
    expect(await loadConn(store)).toBeNull();
    await saveConn(store, { url: 'https://s.example', key: 'secret-key-1234567890' });
    await store.put({ id: 'd1', name: 'a', md: 'x', createdAt: 1, updatedAt: 1 });
    await setLink(store, 'd1', { name: 'a.md', etag: 'e1', base: 'x' });
    expect(await loadConn(store)).toEqual({ url: 'https://s.example', key: 'secret-key-1234567890' });
    const json = JSON.stringify(await makeBackup(store));
    expect(json).not.toContain('secret-key');
    expect(json).not.toContain('a.md');
    await saveConn(store, null);
    expect(await loadConn(store)).toBeNull();
  });

  it('forgets a doc link when the doc is deleted', async () => {
    await store.put({ id: 'd1', name: 'a', md: 'x', createdAt: 1, updatedAt: 1 });
    await setLink(store, 'd1', { name: 'a.md', etag: 'e1', base: 'x' });
    await store.remove('d1');
    expect(await getLink(store, 'd1')).toBeUndefined();
    expect((await allLinks(store)).size).toBe(0);
  });
});

describe('sync state', () => {
  const remote = (name: string, etag: string): RemoteScript => ({ name, etag, size: 1, uploaded: 1 });
  it('tells same, edited here, changed there, both, not here and deleted there apart', () => {
    const link = { name: 'a.md', etag: 'e1', base: 'A' };
    expect(stateOf('A', link, remote('a.md', 'e1'))).toBe('synced');
    expect(stateOf('A2', link, remote('a.md', 'e1'))).toBe('edited');
    expect(stateOf('A', link, remote('a.md', 'e2'))).toBe('behind');
    expect(stateOf('A2', link, remote('a.md', 'e2'))).toBe('both');
    expect(stateOf('A', link, null)).toBe('gone');
    const rows = syncRows([remote('b.md', 'e5'), remote('a.md', 'e1')], [{ id: 'd1', md: 'A2', name: '가' }, { id: 'd9', md: 'mine', name: '내 것' }],
      new Map([['d1', link], ['d2', { name: 'z.md', etag: 'e3', base: 'Z' }]]));
    expect(rows.map(r => [r.name, r.state, r.docId])).toEqual([['a.md', 'edited', 'd1'], ['b.md', 'new', null]]);
  });

  it('names a new file by the first script id', () => {
    expect(nameFor(md('ch2_intro'))).toBe('ch2_intro.md');
    expect(nameFor('# 제목만\n\n---\n\n지문.\n')).toBeNull();
  });
});

describe('openRemote', () => {
  it('brings a server script onto the device once, linked to its version', async () => {
    const f = server.seed('ch1_intro.md', md('ch1_intro'));
    const id = await openRemote(store, server, 'ch1_intro.md');
    expect((await store.get(id))?.md).toBe(f.md);
    expect((await store.get(id))?.name).toBe('시험 「ch1_intro」');
    expect(await getLink(store, id)).toEqual({ server: 'https://a.test', name: 'ch1_intro.md', etag: f.etag, base: f.md });
    expect(await openRemote(store, server, 'ch1_intro.md')).toBe(id);
    expect((await store.list()).length).toBe(1);
  });

  it('takes the newer server text when the device has no temporary save, and keeps a temporary save as it is', async () => {
    server.seed('a.md', md('a', '첫 판.'));
    const id = await openRemote(store, server, 'a.md');
    const v2 = server.seed('a.md', md('a', '다른 기기 판.'));
    await openRemote(store, server, 'a.md');
    expect((await store.get(id))?.md).toBe(v2.md);
    expect((await getLink(store, id))?.etag).toBe(v2.etag);
    const d = (await store.get(id))!;
    await store.put({ ...d, md: md('a', '내 임시 저장.') });
    server.seed('a.md', md('a', '또 다른 판.'));
    await openRemote(store, server, 'a.md');
    expect((await store.get(id))?.md).toBe(md('a', '내 임시 저장.'));
    expect((await getLink(store, id))?.etag).toBe(v2.etag);
  });
});

describe('uploadDoc', () => {
  it('reopens the uploaded text after another tab removed the device copy during PUT', async () => {
    server.seed('a.md', md('a'));
    const id = await openRemote(store, server, 'a.md');
    const put = server.put.bind(server);
    server.put = async (...args) => { await store.remove(id); return put(...args); };
    expect((await uploadDoc(store, server, id, DEFAULT_SETTINGS)).kind).toBe('ok');
    expect(await store.get(id)).toBeUndefined();
    expect((await allLinks(store)).size).toBe(0);
    const reopened = await openRemote(store, server, 'a.md');
    expect((await store.get(reopened))?.md).toBe(md('a'));
  });

  it('heals a pre-existing orphan and does not roll back a newer link', async () => {
    const old = { server: server.server, name: 'a.md', etag: 'old', base: md('a') };
    await store.kvPut(linkKey('gone'), old);
    server.seed('a.md', md('a'));
    const id = await openRemote(store, server, 'a.md');
    expect(await getLink(store, 'gone')).toBeUndefined();
    const current = await getLink(store, id);
    expect(await store.updateLink(id, old, undefined)).toBe('conflict');
    expect(await getLink(store, id)).toEqual(current);
  });

  it('writes over the version the doc came from and moves the link on', async () => {
    server.seed('a.md', md('a'));
    const id = await openRemote(store, server, 'a.md');
    const d = (await store.get(id))!;
    await store.put({ ...d, md: md('a', '고친 줄.') });
    expect(await uploadDoc(store, server, id, DEFAULT_SETTINGS)).toEqual({ kind: 'ok', name: 'a.md' });
    expect(server.files.get('a.md')?.md).toBe(md('a', '고친 줄.'));
    expect(await getLink(store, id)).toEqual({ server: 'https://a.test', name: 'a.md', etag: server.files.get('a.md')!.etag, base: md('a', '고친 줄.') });
  });

  it('never writes over a version made on another device', async () => {
    const v1 = server.seed('a.md', md('a'));
    const id = await openRemote(store, server, 'a.md');
    await store.put({ ...(await store.get(id))!, md: md('a', '내 판.') });
    const v2 = server.seed('a.md', md('a', '남의 판.'));
    const r = await uploadDoc(store, server, id, DEFAULT_SETTINGS);
    expect(r).toEqual({ kind: 'conflict', name: 'a.md', current: { etag: v2.etag, md: v2.md }, linked: true });
    expect(server.puts.at(-1)).toEqual({ name: 'a.md', base: v1.etag });
    expect(server.files.get('a.md')?.md).toBe(md('a', '남의 판.'));
    // keeping mine writes over the version the user saw
    expect((await uploadDoc(store, server, id, DEFAULT_SETTINGS, { etag: v2.etag })).kind).toBe('ok');
    expect(server.files.get('a.md')?.md).toBe(md('a', '내 판.'));
  });

  it('creates a device-only doc under its script id, and not over a file of that name', async () => {
    await store.put({ id: 'mine', name: '새 것', md: md('ch9_new'), createdAt: 1, updatedAt: 1 });
    expect(await uploadDoc(store, server, 'mine', DEFAULT_SETTINGS)).toEqual({ kind: 'ok', name: 'ch9_new.md' });
    expect(server.puts.at(-1)).toEqual({ name: 'ch9_new.md', base: null });
    await store.put({ id: 'other', name: '같은 id', md: md('ch9_new', '딴 글.'), createdAt: 1, updatedAt: 1 });
    expect(await uploadDoc(store, server, 'other', DEFAULT_SETTINGS)).toMatchObject({ kind: 'conflict', linked: false });
  });

  it('sends nothing the game would stop on, or that has no script id', async () => {
    await store.put({ id: 'bad', name: 'x', md: md('bad', '- 메모: 게임이 못 보여 줌'), createdAt: 1, updatedAt: 1 });
    expect((await uploadDoc(store, server, 'bad', DEFAULT_SETTINGS)).kind).toBe('check');
    await store.put({ id: 'noid', name: 'x', md: '# 제목\n\n- 스크립트 ID: `Bad Id`\n\n---\n\n지문.\n[장면 끝]\n', createdAt: 1, updatedAt: 1 });
    expect((await uploadDoc(store, server, 'noid', DEFAULT_SETTINGS)).kind).toBe('noName');
    expect(server.puts).toEqual([]);
  });

  it('takes the server text after a conflict and keeps the device text as a version', async () => {
    server.seed('a.md', md('a'));
    const id = await openRemote(store, server, 'a.md');
    await store.put({ ...(await store.get(id))!, md: md('a', '내 판.') });
    const v2 = server.seed('a.md', md('a', '남의 판.'));
    await takeServer(store, id, server.server, 'a.md', v2);
    expect((await store.get(id))?.md).toBe(v2.md);
    expect((await store.versions(id))[0].md).toBe(md('a', '내 판.'));
    expect(await getLink(store, id)).toEqual({ server: 'https://a.test', name: 'a.md', etag: v2.etag, base: v2.md });
  });
});

describe('uploadAll', () => {
  it('uploads every temporary save and publishes once, listing what it could not upload', async () => {
    server.seed('a.md', md('a'));
    server.seed('b.md', md('b'));
    server.seed('c.md', md('c'));
    const ids = [await openRemote(store, server, 'a.md'), await openRemote(store, server, 'b.md'), await openRemote(store, server, 'c.md')];
    for (const [k, id] of ids.entries()) await store.put({ ...(await store.get(id))!, md: md('abc'[k], `고침 ${k}.`) });
    server.seed('c.md', md('c', '남의 판.'));
    const r = await uploadAll(store, server, ids, DEFAULT_SETTINGS);
    expect(r.uploaded).toEqual(['a.md', 'b.md']);
    expect(r.blocked).toEqual([{ docId: ids[2], title: '시험 「c」', why: 'conflict' }]);
    expect(r.published).toBe(true);
    expect(server.publishes).toBe(1);
  });

  it('does not publish when nothing went up', async () => {
    server.down = true;
    await store.put({ id: 'x', name: 'x', md: md('x'), createdAt: 1, updatedAt: 1 });
    const r = await uploadAll(store, server, ['x'], DEFAULT_SETTINGS);
    expect(r).toEqual({ uploaded: [], blocked: [{ docId: 'x', title: 'x', why: 'error' }], published: false });
    expect(server.publishes).toBe(0);
  });
});

describe('opening a server script while this device changes it (review E-09)', () => {
  it('keeps an edit another tab saved while the server answered', async () => {
    server.seed('a.md', md('a', '첫 판.'));
    const id = await openRemote(store, server, 'a.md');
    const link = await getLink(store, id);
    server.seed('a.md', md('a', '서버에서 고친 판.'));
    const before = (await store.get(id))!;
    server.onGet = async () => { expect(await store.putIf({ ...before, md: md('a', '다른 탭 글.'), updatedAt: before.updatedAt + 1 }, before)).toBe('ok'); };
    expect(await openRemote(store, server, 'a.md')).toBe(id);
    expect((await store.get(id))?.md).toBe(md('a', '다른 탭 글.'));
    expect(await getLink(store, id)).toEqual(link);
  });

  it('does not bring back a doc deleted while the server answered', async () => {
    server.seed('a.md', md('a', '첫 판.'));
    const id = await openRemote(store, server, 'a.md');
    server.seed('a.md', md('a', '서버에서 고친 판.'));
    server.onGet = () => store.remove(id);
    await expect(openRemote(store, server, 'a.md')).rejects.toThrow('지운 대본');
    expect(await store.get(id)).toBeUndefined();
    expect(await getLink(store, id)).toBeUndefined();
    expect(await store.list()).toEqual([]);
  });

  it('makes one doc when the same server script is opened twice at once', async () => {
    server.seed('a.md', md('a'));
    const [x, y] = await Promise.all([openRemote(store, server, 'a.md'), openRemote(store, server, 'a.md')]);
    expect(x).toBe(y);
    expect((await store.list()).length).toBe(1);
  });

  it('writes a doc and its link in one go, only over what the caller read', async () => {
    const doc = { id: 'd1', name: 'a', md: 'A', createdAt: 1, updatedAt: 1 };
    const l1 = { server: 'https://a.test', name: 'a.md', etag: 'e1', base: 'A' };
    await store.put(doc);
    await store.kvPut(linkKey('d1'), l1);
    const next = { ...doc, md: 'B', updatedAt: 2 }, l2 = { ...l1, etag: 'e2', base: 'B' };
    // the link moved on since it was read: neither is written
    expect(await store.putLinked(next, l2, doc, { ...l1, etag: 'e0' })).toBe('conflict');
    expect(await store.get('d1')).toEqual(doc);
    expect(await store.kvGet(linkKey('d1'))).toEqual(l1);
    expect(await store.putLinked(next, l2, doc, l1)).toBe('ok');
    expect(await store.get('d1')).toEqual(next);
    expect(await store.kvGet(linkKey('d1'))).toEqual(l2);
    // a new doc is refused while another doc is tied to the same server file
    expect(await store.putLinked({ ...doc, id: 'd2' }, l2, undefined, undefined)).toBe('conflict');
    expect(await store.get('d2')).toBeUndefined();
  });
});

describe('uploading the copy the editor saved (review E-10)', () => {
  it('sends the copy it is given', async () => {
    server.seed('a.md', md('a'));
    const id = await openRemote(store, server, 'a.md');
    const mine = { ...(await store.get(id))!, md: md('a', '내가 올릴 글.'), updatedAt: 5 };
    await store.put(mine);
    expect(await uploadDoc(store, server, id, DEFAULT_SETTINGS, undefined, mine)).toEqual({ kind: 'ok', name: 'a.md' });
    expect(server.files.get('a.md')?.md).toBe(mine.md);
  });

  it('sends nothing when the store holds another text by now', async () => {
    server.seed('a.md', md('a'));
    const id = await openRemote(store, server, 'a.md');
    const mine = { ...(await store.get(id))!, md: md('a', '내가 올릴 글.'), updatedAt: 5 };
    await store.put(mine);
    await store.put({ ...mine, md: md('a', '다른 탭 미완성.'), updatedAt: 6 });
    expect(await uploadDoc(store, server, id, DEFAULT_SETTINGS, undefined, mine)).toEqual({ kind: 'changed' });
    await store.remove(id);
    expect(await uploadDoc(store, server, id, DEFAULT_SETTINGS, undefined, mine)).toEqual({ kind: 'changed' });
    expect(server.puts).toEqual([]);
  });
});

describe('more than one server (review E-11)', () => {
  it('keeps a file of one server apart from a file of the same name on another', async () => {
    server.seed('a.md', md('a', 'A 서버 글.'));
    const idA = await openRemote(store, server, 'a.md');
    const other = new FakeServer('https://b.test');
    other.seed('a.md', md('a', 'B 서버 글.'));
    const idB = await openRemote(store, other, 'a.md');
    expect(idB).not.toBe(idA);
    expect((await store.get(idA))?.md).toBe(md('a', 'A 서버 글.'));
    expect((await store.get(idB))?.md).toBe(md('a', 'B 서버 글.'));
    expect([...(await allLinks(store, server.server)).keys()]).toEqual([idA]);
    expect([...(await allLinks(store, other.server)).keys()]).toEqual([idB]);
    expect(await getLink(store, idA, other.server)).toBeUndefined();
  });

  it('uploads a doc of another server here only as a new file, then ties it here', async () => {
    server.seed('a.md', md('a', 'A 서버 글.'));
    const id = await openRemote(store, server, 'a.md');
    const other = new FakeServer('https://b.test');
    other.seed('a.md', md('a', 'B 서버 글.'));
    expect(await uploadDoc(store, other, id, DEFAULT_SETTINGS)).toMatchObject({ kind: 'conflict', linked: false });
    expect(other.puts).toEqual([{ name: 'a.md', base: null }]);
    expect(other.files.get('a.md')?.md).toBe(md('a', 'B 서버 글.'));
    const empty = new FakeServer('https://c.test');
    expect(await uploadDoc(store, empty, id, DEFAULT_SETTINGS)).toEqual({ kind: 'ok', name: 'a.md' });
    expect((await getLink(store, id))?.server).toBe('https://c.test');
  });

  it('ties an older link (made before servers were told apart) to this server only when it has that very version', async () => {
    const f = server.seed('a.md', md('a'));
    server.seed('b.md', md('b'));
    await store.put({ id: 'x', name: 'x', md: f.md, createdAt: 1, updatedAt: 1 });
    await store.kvPut(linkKey('x'), { name: 'a.md', etag: f.etag, base: f.md });
    await store.put({ id: 'y', name: 'y', md: 'B', createdAt: 1, updatedAt: 1 });
    await store.kvPut(linkKey('y'), { name: 'b.md', etag: 'e-old', base: 'B' });
    expect(await adoptLinks(store, server.server, await server.list())).toBe(1);
    expect(await getLink(store, 'x', server.server)).toEqual({ server: server.server, name: 'a.md', etag: f.etag, base: f.md });
    expect(await getLink(store, 'y', server.server)).toBeUndefined();
    expect(await getLink(store, 'y')).toEqual({ name: 'b.md', etag: 'e-old', base: 'B' });
    expect([...(await allLinks(store, server.server)).keys()]).toEqual(['x']);
  });
});

// Review 2026-12-22 (Opus 5.6): two server files with one script id stop the publish for every
// script, and the app only learned "게임 반영 실패"; and every new doc carried the same placeholder id.
describe('a script id that another server file holds', () => {
  const two = (a: string, b: string) => `${md(a)}\n---\n\n## 다음 (\`${b}\`)\n\n지문.\n[장면 끝]\n`;
  const doc = async (id: string, text: string) => {
    await store.put({ id, name: id, md: text, createdAt: 1, updatedAt: 1 });
    return id;
  };

  it('is not uploaded: the publish would stop on it', async () => {
    server.seed('greet_taeho.md', two('greet_taeho', 'heat_taeho'));
    const r = await uploadDoc(store, server, await doc('d1', md('heat_taeho')), DEFAULT_SETTINGS);
    expect(r).toEqual({ kind: 'dupId', id: 'heat_taeho', other: 'greet_taeho.md' });
    expect(server.puts).toEqual([]);
  });

  it('is checked again when an edit brings the id in, and an edit that brings none asks the server nothing more', async () => {
    server.seed('ch1_b.md', md('ch1_b'));
    const id = await doc('d1', md('ch1_a'));
    expect(await uploadDoc(store, server, id, DEFAULT_SETTINGS)).toEqual({ kind: 'ok', name: 'ch1_a.md' });
    const d = (await store.get(id))!;
    await store.put({ ...d, md: two('ch1_a', 'ch1_b') });
    expect(await uploadDoc(store, server, id, DEFAULT_SETTINGS)).toEqual({ kind: 'dupId', id: 'ch1_b', other: 'ch1_b.md' });
    let lists = 0;
    const list = server.list.bind(server);
    server.list = async () => { lists++; return list(); };
    await store.put({ ...d, md: md('ch1_a', '고친 지문.') });
    expect(await uploadDoc(store, server, id, DEFAULT_SETTINGS)).toEqual({ kind: 'ok', name: 'ch1_a.md' });
    expect(lists).toBe(0);
  });

  it('is found between two new docs of one 모두 올리기', async () => {
    const r = await uploadAll(store, server, [await doc('d1', two('ch1_a', 'ch1_x')), await doc('d2', two('ch1_b', 'ch1_x'))], DEFAULT_SETTINGS);
    expect(r.uploaded).toEqual(['ch1_a.md']);
    expect(r.blocked).toEqual([{ docId: 'd2', title: 'd2', why: 'dupId' }]);
  });

  it('a new doc is not uploaded under its placeholder id', async () => {
    expect(nameFor(newDocMarkdown(new Date(2026, 11, 22)))).toBeNull();
    const r = await uploadDoc(store, server, await doc('d1', `${newDocMarkdown(new Date(2026, 11, 22))}지문.\n[장면 끝]\n`), DEFAULT_SETTINGS);
    expect(r).toEqual({ kind: 'noName' });
  });
});

// The library stopped asking after one failed request, never asked at all after 수정 완료 in the
// editor (it showed "게임에 반영하는 중…" for good), and took the publish before ours for ours.
describe('publishing (how the publish asked for goes)', () => {
  const run = (number: number, status = 'completed', created = 1_000_000): PublishRun => ({ number, status, conclusion: status === 'completed' ? 'success' : null, created: new Date(created).toISOString() });
  beforeEach(resetPublishWatch);

  it('waits while the newest run is going, whoever asked for it', () => {
    expect(publishing(null, run(3, 'in_progress'))).toBe(true);
    expect(publishing(null, run(3))).toBe(false);
    expect(publishing(null, null)).toBe(false);
  });

  it('does not take the run before ours for ours, even seconds apart', () => {
    noteRun(run(9));
    noteAsked(1_000_500);
    expect(lastAsked()).toEqual({ at: 1_000_500, after: 9 });
    expect(publishing(lastAsked(), run(9), 1_001_000)).toBe(true);
    expect(publishing(lastAsked(), run(10), 1_001_000)).toBe(false);
  });

  it('goes by the time when no run was seen before, and gives up in the end', () => {
    noteAsked(1_000_000);
    expect(publishing(lastAsked(), run(9, 'completed', 1_000_000 - 3_600_000), 1_001_000)).toBe(true);
    expect(publishing(lastAsked(), run(10, 'completed', 1_000_900), 1_001_000)).toBe(false);
    expect(publishing(lastAsked(), run(9, 'completed', 1_000_000 - 3_600_000), 1_000_000 + GIVE_UP_MS)).toBe(false);
  });
});

describe('deleteRemote', () => {
  it('keeps the new link if a deleted file was recreated before the response arrived', async () => {
    const first = server.seed('a.md', md('a'));
    const id = await openRemote(store, server, 'a.md');
    const remove = server.remove.bind(server);
    server.remove = async (name, base) => {
      const reply = await remove(name, base);
      server.seed(name, md('a', '새로 올린 판.'));
      await openRemote(store, server, name);
      return reply;
    };
    expect(await deleteRemote(store, server, 'a.md', first.etag)).toEqual({ kind: 'ok', docId: id });
    expect((await getLink(store, id))?.etag).toBe((await server.get('a.md')).etag);
  });

  const texts = async () => (await Promise.all((await store.list()).map(d => store.get(d.id)))).map(d => d!.md);

  it('deletes a script never opened here, and keeps its text as a doc of this device', async () => {
    const f = server.seed('a.md', md('a'));
    server.seed('b.md', md('b'));
    const r = await deleteRemote(store, server, 'a.md', f.etag);
    expect(r.kind).toBe('ok');
    expect([...server.files.keys()]).toEqual(['b.md']);
    expect(await texts()).toEqual([f.md]);
    expect((await allLinks(store)).size).toBe(0);
    // so it can go back up as a new file
    const [d] = await store.list();
    expect(await uploadDoc(store, server, d.id, DEFAULT_SETTINGS)).toEqual({ kind: 'ok', name: 'a.md' });
    expect(server.files.get('a.md')?.md).toBe(f.md);
  });

  it('keeps an edit not uploaded as it is, with the server text among its versions', async () => {
    const f = server.seed('a.md', md('a'));
    const id = await openRemote(store, server, 'a.md');
    await store.put({ ...(await store.get(id))!, md: md('a', '올리지 않은 고침.') });
    expect(await deleteRemote(store, server, 'a.md', f.etag)).toEqual({ kind: 'ok', docId: id });
    expect(await texts()).toEqual([md('a', '올리지 않은 고침.')]);
    expect((await store.versions(id)).map(v => v.md)).toEqual([f.md]);
    expect(await getLink(store, id)).toBeUndefined();
  });

  it('deletes nothing when the server holds another version than the list showed', async () => {
    const old = server.seed('a.md', md('a'));
    const now = server.seed('a.md', md('a', '다른 기기 판.'));
    expect(await deleteRemote(store, server, 'a.md', old.etag)).toEqual({ kind: 'changed' });
    expect(server.files.get('a.md')).toEqual(now);
    expect(server.removes).toEqual([]);
    expect(await store.list()).toEqual([]);
  });

  it('deletes nothing when another device uploads while it is being deleted', async () => {
    const f = server.seed('a.md', md('a'));
    const id = await openRemote(store, server, 'a.md');
    server.onRemove = () => { server.seed('a.md', md('a', '그 사이 올린 판.')); };
    expect(await deleteRemote(store, server, 'a.md', f.etag)).toEqual({ kind: 'changed' });
    expect(server.files.get('a.md')?.md).toBe(md('a', '그 사이 올린 판.'));
    expect((await getLink(store, id))?.name).toBe('a.md');
  });

  it('says so when the script is already gone from the server', async () => {
    expect(await deleteRemote(store, server, 'a.md', 'e1')).toEqual({ kind: 'gone' });
    expect(await store.list()).toEqual([]);
  });

  it('does not touch the server when this device cannot keep the text', async () => {
    const f = server.seed('a.md', md('a'));
    const full: Store = { ...store, putLinked: () => Promise.reject(new Error('disk full')) };
    await expect(deleteRemote(full, server, 'a.md', f.etag)).rejects.toThrow('disk full');
    const id = await openRemote(store, server, 'a.md');
    await store.put({ ...(await store.get(id))!, md: md('a', '고침.') });
    const noVersion: Store = { ...store, addVersion: () => Promise.reject(new Error('disk full')) };
    await expect(deleteRemote(noVersion, server, 'a.md', f.etag)).rejects.toThrow('disk full');
    expect(server.removes).toEqual([]);
    expect(server.files.get('a.md')).toEqual(f);
  });
});

describe('the server picture and sound names (spec 2026-12-31-script-editor-polish §2.3, §2.5)', () => {
  const conn = { url: 'https://s.test', key: 'k'.repeat(40) };
  type Call = { url: string; init?: RequestInit };
  const fake = (calls: Call[], res: () => Response) => (async (url: string, init: RequestInit) => { calls.push({ url, init }); return res(); }) as unknown as typeof fetch;
  it('asks GET /assets with the key and keeps only names', async () => {
    const calls: Call[] = [];
    const api = serverApi(conn, fake(calls, () => Response.json({ art: ['cg_a_01', 7, 'bg_b'], sound: ['sfx_door'] })));
    expect(await api.assets()).toEqual({ art: ['cg_a_01', 'bg_b'], sound: ['sfx_door'] });
    expect(calls[0].url).toBe('https://s.test/assets');
    expect(new Headers(calls[0].init?.headers).get('Authorization')).toBe(`Bearer ${'k'.repeat(40)}`);
  });

  it('takes a server from before the list (404) as one with no names', async () => {
    const api = serverApi(conn, fake([], () => Response.json({ error: 'path' }, { status: 404 })));
    expect(await api.assets()).toEqual({ art: [], sound: [] });
  });

  it('keeps the names per server and asks again once they are 10 minutes old, or when told to', async () => {
    server.art = ['cg_a_01'];
    const first = await serverAssets(store, server, false, 1_000);
    expect(first).toEqual({ assets: { art: ['cg_a_01'], sound: [], at: 1_000 }, error: null });
    server.art = ['cg_a_01', 'cg_a_02'];
    expect((await serverAssets(store, server, false, 1_000 + ASSETS_FRESH_MS - 1)).assets?.art).toEqual(['cg_a_01']);
    expect(server.assetCalls).toBe(1);
    expect((await serverAssets(store, server, true, 2_000)).assets?.art).toEqual(['cg_a_01', 'cg_a_02']);
    expect((await serverAssets(store, server, false, 2_000 + ASSETS_FRESH_MS)).assets?.at).toBe(2_000 + ASSETS_FRESH_MS);
    expect(server.assetCalls).toBe(3);
    expect(await keptAssets(store, 'https://other.test')).toBeNull();
  });

  it('gives the kept names and the reason when the server cannot be reached', async () => {
    server.sound = ['sfx_door'];
    await serverAssets(store, server, false, 1_000);
    server.down = true;
    const r = await serverAssets(store, server, true, 2_000);
    expect(r.assets?.sound).toEqual(['sfx_door']);
    expect(r.error).toBe('down');
    expect((await serverAssets(store, new FakeServer('https://none.test'), false, 2_000)).assets).toEqual({ art: [], sound: [], at: 2_000 });
  });
});
