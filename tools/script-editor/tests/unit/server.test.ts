// The script server client and the device <-> server sync (spec 2026-12-21-script-server-design §4, §6–7).
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadConn, saveConn, serverApi, serverUrl, ServerError, type RemoteScript, type ServerApi } from '../../src/server/client';
import { allLinks, getLink, nameFor, openRemote, setLink, stateOf, syncRows, takeServer, uploadAll, uploadDoc } from '../../src/server/sync';
import { DEFAULT_SETTINGS } from '../../src/core/settings';
import { makeBackup } from '../../src/store/backup';
import { openStore, type Store } from '../../src/store/store';

const md = (id: string, line = '지문.') => `# 시험 「${id}」\n\n- 스크립트 ID: \`${id}\`\n\n---\n\n${line}\n[장면 끝]\n`;

/** An in-memory script server with the Worker's rules (etag check, create only when absent). */
class FakeServer implements ServerApi {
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
    return { ...f };
  }
  async put(name: string, text: string, base: string | null) {
    if (this.down) throw new ServerError(0, 'down');
    this.puts.push({ name, base });
    const cur = this.files.get(name);
    if (base === null ? cur : !cur || cur.etag !== base) return { ok: false as const, current: cur ? { ...cur } : null };
    return { ok: true as const, etag: this.seed(name, text).etag };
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
    expect(await getLink(store, id)).toEqual({ name: 'ch1_intro.md', etag: f.etag, base: f.md });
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
  it('writes over the version the doc came from and moves the link on', async () => {
    server.seed('a.md', md('a'));
    const id = await openRemote(store, server, 'a.md');
    const d = (await store.get(id))!;
    await store.put({ ...d, md: md('a', '고친 줄.') });
    expect(await uploadDoc(store, server, id, DEFAULT_SETTINGS)).toEqual({ kind: 'ok', name: 'a.md' });
    expect(server.files.get('a.md')?.md).toBe(md('a', '고친 줄.'));
    expect(await getLink(store, id)).toEqual({ name: 'a.md', etag: server.files.get('a.md')!.etag, base: md('a', '고친 줄.') });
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
    await takeServer(store, id, 'a.md', v2);
    expect((await store.get(id))?.md).toBe(v2.md);
    expect((await store.versions(id))[0].md).toBe(md('a', '내 판.'));
    expect(await getLink(store, id)).toEqual({ name: 'a.md', etag: v2.etag, base: v2.md });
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
