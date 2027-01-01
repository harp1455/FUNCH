import { publishBoard } from '../src/board.ts';
// The script server's routes against an in-memory bucket and a stand-in for the GitHub API.
// Spec: docs/superpowers/specs/2026-12-21-script-server-design.md §4
import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';
import { makeHandler, type Bucket, type Env } from '../src/index.ts';

type Obj = { body: string; etag: string; uploaded: Date };

/** The part of an R2 bucket the Worker uses, kept in memory. `pageSize` makes list() page. */
class MemBucket implements Bucket {
  objects = new Map<string, Obj>();
  pageSize = 1000;
  private n = 0;
  async get(key: string) {
    const o = this.objects.get(key);
    return o ? { key, etag: o.etag, size: o.body.length, uploaded: o.uploaded, text: async () => o.body } : null;
  }
  async put(key: string, value: string, opts?: { onlyIf?: { etagMatches?: string } | Headers }) {
    const cur = this.objects.get(key);
    const c = opts?.onlyIf;
    if (c instanceof Headers) {
      if (c.get('If-None-Match') === '*' && cur) return null;
    } else if (c?.etagMatches !== undefined && (!cur || cur.etag !== c.etagMatches)) {
      return null;
    }
    const o = { body: value, etag: `e${++this.n}`, uploaded: new Date(1_700_000_000_000 + this.n) };
    this.objects.set(key, o);
    return { key, etag: o.etag, size: value.length, uploaded: o.uploaded };
  }
  /** Runs just before a delete, as another request could; throwing makes the delete fail. */
  onDelete: (() => void | Promise<void>) | null = null;
  async delete(key: string) {
    await this.onDelete?.();
    this.objects.delete(key);
  }
  async list(opts: { prefix: string; cursor?: string }) {
    const keys = [...this.objects.keys()].filter(k => k.startsWith(opts.prefix)).sort();
    const from = opts.cursor ? Number(opts.cursor) : 0;
    const page = keys.slice(from, from + this.pageSize);
    const truncated = from + this.pageSize < keys.length;
    return {
      objects: page.map(key => { const o = this.objects.get(key)!; return { key, etag: o.etag, size: o.body.length, uploaded: o.uploaded }; }),
      truncated,
      ...(truncated ? { cursor: String(from + this.pageSize) } : {}),
    };
  }
}

const KEY = 'k'.repeat(40);
const P = 'funch/upload/scripts/';
const ORIGIN = 'https://harp1455.github.io';
let bucket: MemBucket;
let env: Env;
let calls: { url: string; init: RequestInit }[];
let reply: () => Response;
let handle: (r: Request, e: Env) => Promise<Response>;

beforeEach(() => {
  bucket = new MemBucket();
  env = { BUCKET: bucket, EDITOR_TOKEN: KEY, GH_TOKEN: 'gh-secret', REPO: 'harp1455/FUNCH', WORKFLOW: 'content.yml', PREFIX: P };
  calls = [];
  reply = () => new Response(null, { status: 204 });
  handle = makeHandler(async (url, init) => { calls.push({ url: String(url), init: init ?? {} }); return reply(); });
});

function req(method: string, path: string, opts: { key?: string | null; body?: unknown; origin?: string } = {}): Request {
  const headers = new Headers({ Origin: opts.origin ?? ORIGIN });
  if (opts.key !== null) headers.set('Authorization', `Bearer ${opts.key ?? KEY}`);
  if (opts.body !== undefined) headers.set('Content-Type', 'application/json');
  return new Request(`https://scripts.example.workers.dev${path}`, {
    method, headers, body: opts.body === undefined ? undefined : typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body),
  });
}

async function call(method: string, path: string, opts?: Parameters<typeof req>[2]) {
  const r = await handle(req(method, path, opts), env);
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null, headers: r.headers };
}

describe('access', () => {
  it('answers 401 without the editor key or with a wrong one', async () => {
    assert.equal((await call('GET', '/scripts', { key: null })).status, 401);
    assert.equal((await call('GET', '/scripts', { key: 'x'.repeat(40) })).status, 401);
    assert.equal((await call('GET', '/scripts', { key: KEY.slice(1) })).status, 401);
  });

  it('answers 503 when the server has no editor key set, whatever the request carries', async () => {
    env.EDITOR_TOKEN = '';
    assert.equal((await call('GET', '/scripts', { key: '' })).status, 503);
  });

  it('lets the editor pages call it from the browser and nobody else', async () => {
    const pre = await handle(new Request('https://s.example/scripts/a.md', {
      method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'authorization,content-type' },
    }), env);
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('Access-Control-Allow-Origin'), ORIGIN);
    assert.match(pre.headers.get('Access-Control-Allow-Headers') ?? '', /Authorization/i);
    assert.match(pre.headers.get('Access-Control-Allow-Methods') ?? '', /PUT/);
    assert.match(pre.headers.get('Access-Control-Allow-Methods') ?? '', /DELETE/);
    for (const o of ['https://localhost', 'capacitor://localhost', 'http://localhost:4317']) {
      assert.equal((await call('GET', '/scripts', { origin: o })).headers.get('Access-Control-Allow-Origin'), o);
    }
    const other = await call('GET', '/scripts', { origin: 'https://evil.example' });
    assert.equal(other.headers.get('Access-Control-Allow-Origin'), null);
    const otherPre = await handle(new Request('https://s.example/scripts', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), env);
    assert.equal(otherPre.headers.get('Access-Control-Allow-Origin'), null);
  });

  it('answers 404 for an unknown path', async () => {
    assert.equal((await call('GET', '/nope')).status, 404);
    assert.equal((await call('DELETE', '/scripts')).status, 405);
    assert.equal((await call('PATCH', '/scripts/a.md')).status, 405);
  });
});

describe('scripts', () => {
  it('lists the md files under the scripts folder only, over every page', async () => {
    bucket.pageSize = 2;
    for (const k of ['a.md', 'b.md', 'c.md', 'Bad Name.md', 'notes.txt']) await bucket.put(P + k, 'x');
    await bucket.put('funch/upload/pack.json', '{}');
    await bucket.put('funch/upload/scripts/sub/d.md', 'x');
    const r = await call('GET', '/scripts');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.scripts.map((s: { name: string }) => s.name), ['a.md', 'b.md', 'c.md']);
    assert.equal(typeof r.body.scripts[0].etag, 'string');
    assert.equal(typeof r.body.scripts[0].uploaded, 'number');
  });

  it('reads one script with its etag, 404 when it is not there', async () => {
    await bucket.put(P + 'ch1_intro.md', '# 제목\n');
    const r = await call('GET', '/scripts/ch1_intro.md');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { name: 'ch1_intro.md', etag: bucket.objects.get(P + 'ch1_intro.md')!.etag, md: '# 제목\n' });
    assert.equal((await call('GET', '/scripts/none.md')).status, 404);
  });

  it('creates a script only when no file has that name', async () => {
    const made = await call('PUT', '/scripts/new.md', { body: { md: '첫 판', base: null } });
    assert.equal(made.status, 200);
    assert.equal(bucket.objects.get(P + 'new.md')!.body, '첫 판');
    assert.equal(made.body.etag, bucket.objects.get(P + 'new.md')!.etag);
    const again = await call('PUT', '/scripts/new.md', { body: { md: '다른 기기', base: null } });
    assert.equal(again.status, 409);
    assert.deepEqual(again.body, { error: 'conflict', current: { etag: made.body.etag, md: '첫 판' } });
    assert.equal(bucket.objects.get(P + 'new.md')!.body, '첫 판');
  });

  it('writes over the version it was based on, and refuses once someone else wrote', async () => {
    const first = await bucket.put(P + 'a.md', 'v1');
    const ok = await call('PUT', '/scripts/a.md', { body: { md: 'v2', base: first!.etag } });
    assert.equal(ok.status, 200);
    const stale = await call('PUT', '/scripts/a.md', { body: { md: 'v3', base: first!.etag } });
    assert.equal(stale.status, 409);
    assert.deepEqual(stale.body.current, { etag: ok.body.etag, md: 'v2' });
    assert.equal(bucket.objects.get(P + 'a.md')!.body, 'v2');
  });

  it('reports a file deleted on the server as a conflict with nothing current', async () => {
    const r = await call('PUT', '/scripts/gone.md', { body: { md: 'v2', base: 'e9' } });
    assert.equal(r.status, 409);
    assert.deepEqual(r.body, { error: 'conflict', current: null });
    assert.equal(bucket.objects.has(P + 'gone.md'), false);
  });

  it('refuses bad names, bad bodies and texts over 1 MB', async () => {
    for (const name of ['A.md', 'a.txt', '..%2Fpack.json', '%2E%2E.md', '-a.md', `${'a'.repeat(65)}.md`]) {
      assert.equal((await call('PUT', `/scripts/${name}`, { body: { md: 'x', base: null } })).status, 400, name);
    }
    assert.equal((await call('PUT', '/scripts/a.md', { body: 'not json' })).status, 400);
    assert.equal((await call('PUT', '/scripts/a.md', { body: { md: 1, base: null } })).status, 400);
    assert.equal((await call('PUT', '/scripts/a.md', { body: { md: 'x', base: 3 } })).status, 400);
    assert.equal((await call('PUT', '/scripts/a.md', { body: { md: '가'.repeat(400_000), base: null } })).status, 413);
    assert.equal(bucket.objects.size, 0);
  });
});

describe('deleting a script', () => {
  const del = (name: string, base?: string, key?: string | null) =>
    call('DELETE', `/scripts/${name}${base === undefined ? '' : `?base=${encodeURIComponent(base)}`}`, key === undefined ? {} : { key });

  it('deletes the version the app saw, and only that file', async () => {
    const a = await bucket.put(P + 'a.md', 'v1');
    await bucket.put(P + 'b.md', 'other');
    const r = await del('a.md', a!.etag);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { name: 'a.md', deleted: true });
    assert.deepEqual([...bucket.objects.keys()], [P + 'b.md']);
  });

  it('keeps a version written meanwhile and sends it back', async () => {
    const first = await bucket.put(P + 'a.md', 'v1');
    const second = await bucket.put(P + 'a.md', 'v2');
    const r = await del('a.md', first!.etag);
    assert.equal(r.status, 409);
    assert.deepEqual(r.body, { error: 'conflict', current: { etag: second!.etag, md: 'v2' } });
    assert.equal(bucket.objects.get(P + 'a.md')!.body, 'v2');
  });

  it('lets no write based on the old version land between the check and the delete', async () => {
    const first = await bucket.put(P + 'a.md', 'v1');
    let late: { status: number } | null = null;
    bucket.onDelete = async () => { late = await call('PUT', '/scripts/a.md', { body: { md: 'v2', base: first!.etag } }); };
    assert.equal((await del('a.md', first!.etag)).status, 200);
    assert.equal(late!.status, 409); // told, not lost without a word
    assert.equal(bucket.objects.size, 0);
  });

  it('leaves a script the game can still read when the bucket fails to delete', async () => {
    const first = await bucket.put(P + 'a.md', '# 제목\n지문.');
    bucket.onDelete = () => { throw new Error('r2 down'); };
    const r = await del('a.md', first!.etag);
    assert.equal(r.status, 500);
    assert.deepEqual(r.body, { error: 'delete' });
    assert.equal(bucket.objects.get(P + 'a.md')!.body.trimEnd(), '# 제목\n지문.');
  });

  it('answers 404 for a file that is not there, and refuses a bad name, no version or no key', async () => {
    assert.equal((await del('none.md', 'e1')).status, 404);
    await bucket.put(P + 'a.md', 'v1');
    await bucket.put('funch/upload/pack.json', '{}');
    assert.equal((await del('a.md')).status, 400);
    assert.equal((await del('a.md', '')).status, 400);
    assert.equal((await del('..%2Fpack.json', 'e2')).status, 400);
    assert.equal((await del('a.md', 'e1', null)).status, 401);
    assert.equal(bucket.objects.size, 2);
  });
});

describe('publish', () => {
  it('starts the content workflow on main with the GitHub token', async () => {
    const r = await call('POST', '/publish');
    assert.equal(r.status, 202);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.github.com/repos/harp1455/FUNCH/actions/workflows/content.yml/dispatches');
    assert.equal(calls[0].init.method, 'POST');
    const h = new Headers(calls[0].init.headers);
    assert.equal(h.get('Authorization'), 'Bearer gh-secret');
    assert.ok(h.get('User-Agent'));
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), { ref: 'main' });
  });

  it('says so when GitHub refuses, without passing on what GitHub said', async () => {
    reply = () => new Response('{"message":"Bad credentials gh-secret"}', { status: 401 });
    const r = await call('POST', '/publish');
    assert.equal(r.status, 502);
    assert.deepEqual(r.body, { error: 'publish', status: 401 });
  });

  it('reports the latest content run', async () => {
    reply = () => Response.json({ workflow_runs: [{ status: 'completed', conclusion: 'success', run_number: 12, created_at: '2026-12-21T16:00:00Z', html_url: 'x' }] });
    const r = await call('GET', '/publish');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { run: { status: 'completed', conclusion: 'success', number: 12, created: '2026-12-21T16:00:00Z' } });
    assert.equal(calls[0].url, 'https://api.github.com/repos/harp1455/FUNCH/actions/workflows/content.yml/runs?branch=main&per_page=1');
    reply = () => Response.json({ workflow_runs: [] });
    assert.deepEqual((await call('GET', '/publish')).body, { run: null });
  });

  it('needs the editor key too', async () => {
    assert.equal((await call('POST', '/publish', { key: null })).status, 401);
    assert.equal(calls.length, 0);
  });
});

describe('GET /assets (spec 2026-12-31-script-editor-polish §2.5)', () => {
  const put = (key: string) => bucket.put(key, 'x');

  it('lists the uploaded picture and sound names, without their type, sorted and once each', async () => {
    for (const k of ['funch/upload/art/cg_taeho_gym_01.webp', 'funch/upload/art/bg_office_day.png', 'funch/upload/art/cg_taeho_gym_01.png',
      'funch/upload/sound/sfx_door.mp3', 'funch/upload/sound/bgm_story.m4a', 'funch/upload/scripts/ch1_intro.md']) await put(k);
    const r = await call('GET', '/assets');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { art: ['bg_office_day', 'cg_taeho_gym_01'], sound: ['bgm_story', 'sfx_door'] });
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  });

  it('leaves out files whose name is not a picture or sound name, and files in folders below', async () => {
    for (const k of ['funch/upload/art/CG Taeho.webp', 'funch/upload/art/cg__x.webp', 'funch/upload/art/noext', 'funch/upload/art/old/cg_old_01.webp',
      'funch/upload/art/cg_ok_01.webp', 'funch/upload/sound/raw-take.ogg', 'funch/live/art/abc/cg_live.webp']) await put(k);
    assert.deepEqual((await call('GET', '/assets')).body, { art: ['cg_ok_01'], sound: [] });
  });

  it('lists only what a release brings: webp/png pictures, mp3/m4a/ogg sounds, no raw_ originals', async () => {
    for (const k of ['funch/upload/art/cg_a_01.jpg', 'funch/upload/art/cg_b_01.PNG', 'funch/upload/art/raw_cg_c_01.png', 'funch/upload/art/cg_d_01.png',
      'funch/upload/sound/sfx_a.wav', 'funch/upload/sound/raw_sfx_b.mp3', 'funch/upload/sound/sfx_c.ogg', 'funch/upload/sound/bgm_d.m4a']) await put(k);
    assert.deepEqual((await call('GET', '/assets')).body, { art: ['cg_d_01'], sound: ['bgm_d', 'sfx_c'] });
  });

  it('reads every page of a long folder', async () => {
    bucket.pageSize = 2;
    for (let i = 0; i < 5; i++) await put(`funch/upload/sound/sfx_${i}.mp3`);
    assert.deepEqual((await call('GET', '/assets')).body.sound, ['sfx_0', 'sfx_1', 'sfx_2', 'sfx_3', 'sfx_4']);
  });

  it('reads the folders the settings name', async () => {
    env = { ...env, ART_PREFIX: 'other/pics/', SOUND_PREFIX: 'other/snd/' };
    await put('other/pics/cg_a_01.webp');
    await put('other/snd/sfx_a.mp3');
    await put('funch/upload/art/cg_b_01.webp');
    assert.deepEqual((await call('GET', '/assets')).body, { art: ['cg_a_01'], sound: ['sfx_a'] });
  });

  it('needs the editor key and a GET', async () => {
    await put('funch/upload/art/cg_a_01.webp');
    assert.equal((await call('GET', '/assets', { key: null })).status, 401);
    assert.equal((await call('GET', '/assets', { key: 'w'.repeat(40) })).status, 401);
    assert.equal((await call('POST', '/assets')).status, 405);
  });
});

describe('operator notices', () => {
  const route = '/notices';
  const live = 'funch/live/notices.json';
  const post = { kind: 'notice', title: '점검 안내', body: '첫 줄\n둘째 줄', start: null, end: null, pinned: false, popup: true };
  const current = () => JSON.parse(bucket.objects.get(live)!.body).posts;
  const put = (body: unknown) => call('PUT', route, { body });

  it('initializes an empty feed only once, without creating an operator draft', async () => {
    await publishBoard(env);
    assert.deepEqual(current(), []);
    const tag = bucket.objects.get(live)!.etag;
    await publishBoard(env);
    assert.equal(bucket.objects.get(live)!.etag, tag);
    assert.equal(bucket.objects.size, 1);
    assert.equal((await put({ base: null, post })).status, 200);
    assert.equal(current().length, 1);
  });

  it('publishes a post independently of scripts and removes it conditionally', async () => {
    assert.equal((await call('GET', route, { key: null })).status, 401);
    assert.equal((await call('PUT', route, { key: 'wrong', body: { post, base: null } })).status, 401);
    assert.equal((await call('GET', route)).body.etag, null);
    const first = await put({ base: null, post });
    assert.equal(first.status, 200);
    const original = first.body.posts[0];
    assert.deepEqual(current(), [original]);
    assert.equal((await put({ base: null, post })).status, 409);
    const changed = await put({ base: first.body.etag, post: { ...original, title: '변경' } });
    assert.notEqual(current()[0].revision, original.revision);
    assert.equal(current()[0].title, '변경');
    assert.equal((await put({ remove: original.id, base: first.body.etag })).status, 409);
    assert.equal((await put({ remove: original.id, base: changed.body.etag })).status, 200);
    assert.deepEqual(current(), []);
    assert.equal(calls.length, 0);
  });

  it('keeps future posts off the public feed through the last millisecond and expires them', async () => {
    const start = Date.now() + 3600000, end = start + 60000;
    const planned = { ...post, kind: 'event', start, end };
    const saved = await put({ base: null, post: planned });
    assert.equal(saved.status, 200);
    assert.deepEqual(current(), []);
    for (const o of bucket.objects.values()) assert.ok(!o.body.includes(post.title));
    assert.equal((await call('GET', route)).body.posts[0].title, post.title);
    const tag = bucket.objects.get(live)!.etag;
    await publishBoard(env, () => start - 1);
    assert.equal(bucket.objects.get(live)!.etag, tag);
    await publishBoard(env, () => start);
    assert.deepEqual(current(), saved.body.posts);
    await publishBoard(env, () => end);
    assert.deepEqual(current(), []);
    assert.equal((await call('GET', route)).body.posts.length, 1);
  });

  it('does not publish cancelled reservations or touch unrelated content', async () => {
    const start = Date.now() + 500000;
    const saved = await put({ base: null, post: { ...post, start } });
    await put({ base: saved.body.etag, remove: saved.body.posts[0].id });
    await publishBoard(env, () => start);
    assert.deepEqual(current(), []);
    assert.ok(![...bucket.objects.keys()].some(k => k.includes('upload/') || k.endsWith('manifest.json')));
  });

  it('rejects invalid posts before writing', async () => {
    for (const bad of [{ body: ' ' }, { title: 't'.repeat(65) }, { end: 1 }, { start: Date.now() - 1 }, { start: 'today' }, { kind: 'html' }, { popup: 1 }, { id: 'other' }]) {
      assert.equal((await put({ base: null, post: { ...post, ...bad } })).status, 400);
    }
    assert.equal(bucket.objects.size, 0);
  });

  it('can retry a failed projection after committing the edit, without losing the edit', async () => {
    const write = bucket.put.bind(bucket);
    bucket.put = async (...args) => { if (args[0] === live) throw new Error('offline'); return write(...args); };
    const saved = await put({ base: null, post });
    assert.equal(saved.body.pending, true);
    bucket.put = write;
    await publishBoard(env);
    assert.deepEqual(current(), saved.body.posts);
    env.NOTICE_KEY = 'wrong'.repeat(10);
    assert.equal((await call('GET', route)).status, 500);
    assert.equal((await put({ base: saved.body.etag, remove: saved.body.posts[0].id })).status, 500);
    assert.deepEqual(current(), saved.body.posts);
  });
});
