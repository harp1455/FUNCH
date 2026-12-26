// The script server (spec 2026-12-21-script-server-design §6): a stand-in server answers the app's
// requests with the Worker's rules, so these runs never leave the machine.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const FIX = new URL('../fixtures/', import.meta.url).pathname;
const EVIDENCE = new URL('../../../../production/qa/evidence/script-editor/', import.meta.url).pathname;
const URL_ = 'https://scripts.test';
const KEY = 'k'.repeat(40);

type File = { etag: string; md: string };

/** The Worker's routes over an in-memory folder, with every PUT and publish counted. */
class FakeServer {
  constructor(readonly url = URL_) {}
  files = new Map<string, File>();
  puts: { name: string; base: string | null; ok: boolean }[] = [];
  deletes: { name: string; base: string | null; ok: boolean }[] = [];
  publishes = 0;
  /** What GET /publish answers when set; else a run in progress once something was published. */
  run: { status: string; conclusion: string | null; number: number; created: string } | null = null;
  private n = 0;
  seed(name: string, md: string): File { const f = { etag: `e${++this.n}`, md }; this.files.set(name, f); return f; }
  async attach(page: Page) {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS' };
    await page.route(`${this.url}/**`, async route => {
      const req = route.request();
      const json = (status: number, body: unknown) => route.fulfill({ status, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (req.headers().authorization !== `Bearer ${KEY}`) return json(401, { error: 'key' });
      const path = new URL(req.url()).pathname;
      if (path === '/scripts') return json(200, { scripts: [...this.files].map(([name, f]) => ({ name, etag: f.etag, size: f.md.length, uploaded: 1 })) });
      if (path === '/publish') {
        if (req.method() === 'POST') { this.publishes++; return json(202, { ok: true }); }
        return json(200, { run: this.run ?? (this.publishes ? { status: 'in_progress', conclusion: null, number: 7, created: new Date().toISOString() } : null) });
      }
      const name = decodeURIComponent(path.slice('/scripts/'.length));
      const cur = this.files.get(name);
      if (req.method() === 'GET') return cur ? json(200, { name, ...cur }) : json(404, { error: 'missing' });
      if (req.method() === 'DELETE') {
        const base = new URL(req.url()).searchParams.get('base');
        if (!cur) return json(404, { error: 'missing' });
        const ok = cur.etag === base;
        this.deletes.push({ name, base, ok });
        if (ok) this.files.delete(name);
        return ok ? json(200, { name, deleted: true }) : json(409, { error: 'conflict', current: cur });
      }
      const { md, base } = req.postDataJSON() as { md: string; base: string | null };
      const ok = base === null ? !cur : !!cur && cur.etag === base;
      this.puts.push({ name, base, ok });
      return ok ? json(200, { name, etag: this.seed(name, md).etag }) : json(409, { error: 'conflict', current: cur ?? null });
    });
  }
}

const fixture = (name: string) => readFileSync(`${FIX}${name}.md`, 'utf8');

async function connect(page: Page, host = 'scripts.test') {
  await page.goto('./#/settings');
  await page.getByLabel('서버 주소').fill(host);
  await page.getByLabel('편집 열쇠').fill(KEY);
  await page.getByRole('button', { name: /^(다시 )?연결하기$|^다시 연결$/ }).click();
  await expect(page.locator('.srv-set [role=status]')).toContainText('연결했습니다');
  await page.goto('./');
}

const row = (page: Page, name: string) => page.locator(`.doc-row[data-name="${name}"]`);

/** Taps the row holding `from`, replaces its text, and leaves the box. */
async function editRow(page: Page, from: string, to: string) {
  const id = await page.locator('.row[data-kind=speech]').filter({ hasText: from }).getAttribute('data-id');
  const r = page.locator(`.row[data-id="${id}"]`);
  await r.locator('.text').click();
  await r.locator('textarea').fill(to);
  await r.locator('textarea').evaluate(e => (e as HTMLTextAreaElement).blur());
  await expect(r.locator('textarea')).toHaveCount(0);
}

test('opens a server script, keeps an edit as a temporary save, and uploads it with 수정 완료', async ({ page }) => {
  const server = new FakeServer();
  const first = server.seed('ch1_intro.md', fixture('ch1-01'));
  await server.attach(page);
  await connect(page);

  await expect(row(page, 'ch1_intro.md')).toHaveAttribute('data-state', 'new');
  await row(page, 'ch1_intro.md').click();
  await expect(page.locator('.rows .row').first()).toBeVisible();
  await editRow(page, '앉을 데는 없으니까 서서 들어.', '서버로 갈 고침.');
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: '내 대본으로' }).click();

  // the edit stays on the device until it is uploaded
  await expect(row(page, 'ch1_intro.md')).toHaveAttribute('data-state', 'edited');
  await expect(page.getByRole('button', { name: '모두 올리기 (1)' })).toBeVisible();
  expect(server.puts).toEqual([]);

  await row(page, 'ch1_intro.md').click();
  await page.getByRole('button', { name: /^수정 완료/ }).click();
  await expect(page.locator('.toast').filter({ hasText: '서버에 올리고 게임 반영을 시작했습니다' })).toBeVisible();
  expect(server.puts).toEqual([{ name: 'ch1_intro.md', base: first.etag, ok: true }]);
  expect(server.files.get('ch1_intro.md')!.md).toContain('**오 지부장:** 서버로 갈 고침.');
  expect(server.publishes).toBe(1);

  await page.getByRole('button', { name: '내 대본으로' }).click();
  await expect(row(page, 'ch1_intro.md')).toHaveAttribute('data-state', 'synced');
  await expect(page.locator('.pub')).toHaveText('게임에 반영하는 중…');
});

test('does not write over a version uploaded from another device; 서버 것 받기 keeps the device text as a version', async ({ page }) => {
  const server = new FakeServer();
  const first = server.seed('ch1_intro.md', fixture('ch1-01'));
  await server.attach(page);
  await connect(page);
  await row(page, 'ch1_intro.md').click();
  await editRow(page, '앉을 데는 없으니까 서서 들어.', '이 기기의 고침.');
  await page.waitForTimeout(800);

  const theirs = server.seed('ch1_intro.md', fixture('ch1-01').replace('앉을 데는 없으니까 서서 들어.', '다른 기기의 고침.'));
  await page.getByRole('button', { name: /^수정 완료/ }).click();
  const sheet = page.getByRole('dialog', { name: '서버 대본이 먼저 바뀌었습니다' });
  await expect(sheet).toBeVisible();
  expect(server.puts).toEqual([{ name: 'ch1_intro.md', base: first.etag, ok: false }]);
  expect(server.files.get('ch1_intro.md')).toEqual(theirs);

  await sheet.getByRole('button', { name: '서버 것 받기' }).click();
  await expect(page.locator('.rows')).toContainText('다른 기기의 고침.');
  await expect(page.locator('.rows')).not.toContainText('이 기기의 고침.');
  expect(server.publishes).toBe(0);
  // the device text is kept in the doc's versions
  const versions = await page.evaluate(() => new Promise<string>((ok, fail) => {
    const r = indexedDB.open('funch-script-editor');
    r.onerror = () => fail(r.error);
    r.onsuccess = () => {
      const g = r.result.transaction('versions').objectStore('versions').getAll();
      g.onsuccess = () => { ok((g.result as { md: string }[]).map(v => v.md).join('\n')); r.result.close(); };
    };
  }));
  expect(versions).toContain('이 기기의 고침.');
});

test.describe('frames', () => {
  // the server list shot is one a person looks at: a whole number of device pixels per CSS pixel
  test.use({ deviceScaleFactor: 2 });

  test('a frame with ✎ lines left shows the count in the server list and still goes up with 수정 완료', async ({ page }) => {
    const server = new FakeServer();
    server.seed('frame_test.md', fixture('frame'));
    await server.attach(page);
    await connect(page);

    // a script not downloaded has no count to show
    await expect(row(page, 'frame_test.md')).toHaveAttribute('data-state', 'new');
    await expect(row(page, 'frame_test.md').locator('.frames')).toHaveCount(0);
    await row(page, 'frame_test.md').click();
    await page.getByRole('button', { name: /^다음 쓸 줄로/ }).click();
    await page.keyboard.type('무진의 손끝에 눈이 간다.');
    await page.locator('.bar h1').click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^수정 완료/ }).click();
    await expect(page.locator('.toast').filter({ hasText: '서버에 올리고 게임 반영을 시작했습니다 · ✎ 4줄 남음' })).toBeVisible();
    expect(server.files.get('frame_test.md')!.md).toContain('\n무진의 손끝에 눈이 간다.\n');
    expect(server.publishes).toBe(1);

    await page.getByRole('button', { name: '내 대본으로' }).click();
    await expect(row(page, 'frame_test.md').locator('.frames')).toHaveText('✎ 4줄 남음');
    await page.screenshot({ path: `${EVIDENCE}frame-server-list.png` });
  });
});

test('모두 올리기 uploads every temporary save and publishes once', async ({ page }) => {
  const server = new FakeServer();
  server.seed('ch1_intro.md', fixture('ch1-01'));
  server.seed('ch1_overheat.md', fixture('ch1-04'));
  await server.attach(page);
  await connect(page);

  for (const [name, from, to] of [['ch1_intro.md', '앉을 데는 없으니까 서서 들어.', '하나 고침.'], ['ch1_overheat.md', '과열이야.', '둘 고침.']]) {
    await row(page, name).click();
    await editRow(page, from, to);
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: '내 대본으로' }).click();
  }
  await page.getByRole('button', { name: '모두 올리기 (2)' }).click();
  await expect(page.locator('.toast').filter({ hasText: '2편을 올리고 게임 반영을 시작했습니다' })).toBeVisible();
  expect(server.puts.map(p => [p.name, p.ok])).toEqual([['ch1_intro.md', true], ['ch1_overheat.md', true]]);
  expect(server.publishes).toBe(1);
  await expect(row(page, 'ch1_intro.md')).toHaveAttribute('data-state', 'synced');
  await expect(row(page, 'ch1_overheat.md')).toHaveAttribute('data-state', 'synced');
});

test('a wrong editor key is refused in the settings and nothing is saved', async ({ page }) => {
  const server = new FakeServer();
  await server.attach(page);
  await page.goto('./#/settings');
  await page.getByLabel('서버 주소').fill('https://scripts.test');
  await page.getByLabel('편집 열쇠').fill('x'.repeat(40));
  await page.getByRole('button', { name: '연결하기' }).click();
  await expect(page.locator('.srv-set [role=status]')).toContainText('편집 열쇠가 맞지 않습니다');
  await page.goto('./');
  await expect(page.locator('.srv')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '대본 서버 연결' })).toBeVisible();
});

/** Every stored server link, read straight from the page. */
const storedLinks = (page: Page) => page.evaluate(() => new Promise<{ key: string; server?: string; name: string }[]>((ok, fail) => {
  const r = indexedDB.open('funch-script-editor');
  r.onerror = () => fail(r.error);
  r.onsuccess = () => {
    const st = r.result.transaction('kv').objectStore('kv');
    const range = IDBKeyRange.bound('link:', 'link:\uffff');
    const k = st.getAllKeys(range), v = st.getAll(range);
    v.onsuccess = () => { ok((v.result as { server?: string; name: string }[]).map((l, i) => ({ key: String(k.result[i]), ...l }))); r.result.close(); };
  };
}));

test('수정 완료 sends nothing when another tab wrote the same script meanwhile (review E-10)', async ({ page }) => {
  const server = new FakeServer();
  server.seed('ch1_intro.md', fixture('ch1-01'));
  await server.attach(page);
  await connect(page);
  await row(page, 'ch1_intro.md').click();
  await expect(page.locator('.rows .row').first()).toBeVisible();

  // tab B: the same script, an unfinished edit saved on the device only
  const other = await page.context().newPage();
  await server.attach(other);
  await other.goto(page.url());
  await expect(other.locator('.rows .row').first()).toBeVisible();
  await editRow(other, '앉을 데는 없으니까 서서 들어.', '다른 탭 미완성.');
  await other.waitForTimeout(1100);

  // tab A: its own edit, then 수정 완료 straight away
  await editRow(page, '앉을 데는 없으니까 서서 들어.', '내가 올릴 글.');
  await page.getByRole('button', { name: /^수정 완료/ }).click();
  await expect(page.locator('.toast').filter({ hasText: '올리지 않았습니다' })).toBeVisible();
  expect(server.puts).toEqual([]);
  expect(server.publishes).toBe(0);
});

test('a script of the same name on another server is another script (review E-11)', async ({ page }) => {
  const a = new FakeServer();
  a.seed('ch1_intro.md', fixture('ch1-01'));
  await a.attach(page);
  const b = new FakeServer('https://other-scripts.test');
  b.seed('ch1_intro.md', fixture('ch1-01').replace('앉을 데는 없으니까 서서 들어.', '다른 서버의 판.'));
  await b.attach(page);

  await connect(page);
  await row(page, 'ch1_intro.md').click();
  await expect(page.locator('.rows')).toContainText('앉을 데는 없으니까 서서 들어.');

  // a link made before servers were told apart is tied to this server when it holds that version
  await page.evaluate(() => new Promise<void>((ok, fail) => {
    const r = indexedDB.open('funch-script-editor');
    r.onerror = () => fail(r.error);
    r.onsuccess = () => {
      const t = r.result.transaction('kv', 'readwrite'), st = t.objectStore('kv');
      const range = IDBKeyRange.bound('link:', 'link:\uffff');
      const k = st.getAllKeys(range), v = st.getAll(range);
      v.onsuccess = () => (v.result as { server?: string }[]).forEach((l, i) => { const { server: _s, ...old } = l; st.put(old, k.result[i]); });
      t.oncomplete = () => { r.result.close(); ok(); };
    };
  }));
  expect((await storedLinks(page))[0].server).toBeUndefined();
  await page.goto('./');
  await expect(row(page, 'ch1_intro.md')).toHaveAttribute('data-state', 'synced');
  await expect.poll(async () => (await storedLinks(page))[0].server).toBe('https://scripts.test');

  // the other server's file of the same name opens as a doc of its own
  await connect(page, 'other-scripts.test');
  await expect(row(page, 'ch1_intro.md')).toHaveAttribute('data-state', 'new');
  await expect(page.getByRole('list', { name: '이 기기에만 있는 대본' })).toContainText('발령');
  await row(page, 'ch1_intro.md').click();
  await expect(page.locator('.rows')).toContainText('다른 서버의 판.');
  const links = await storedLinks(page);
  expect(links.map(l => [l.server, l.name]).sort()).toEqual([['https://other-scripts.test', 'ch1_intro.md'], ['https://scripts.test', 'ch1_intro.md']]);
  expect(new Set(links.map(l => l.key)).size).toBe(2);
});

test('after 수정 완료 the library follows that publish to its end, not the one before it', async ({ page }) => {
  await page.clock.install();
  const server = new FakeServer();
  server.seed('ch1_intro.md', fixture('ch1-01'));
  const run = (number: number, status: string) => ({ status, conclusion: status === 'completed' ? 'success' : null, number, created: new Date().toISOString() });
  server.run = run(9, 'completed');
  await server.attach(page);
  await connect(page);
  await expect(page.locator('.pub')).toContainText('게임 반영 끝: 1.0.9');
  await row(page, 'ch1_intro.md').click();
  await editRow(page, '앉을 데는 없으니까 서서 들어.', '반영을 지켜볼 고침.');
  await page.getByRole('button', { name: /^수정 완료/ }).click();
  await expect.poll(() => server.publishes).toBe(1);
  await page.getByRole('button', { name: '내 대본으로' }).click();
  // GitHub still lists only the publish before ours
  await expect(page.locator('.pub')).toHaveText('게임에 반영하는 중…');
  server.run = run(10, 'in_progress');
  await page.clock.fastForward(15_000);
  await expect(page.locator('.pub')).toHaveText('게임에 반영하는 중…');
  server.run = run(10, 'completed');
  await page.clock.fastForward(15_000);
  await expect(page.locator('.pub')).toContainText('게임 반영 끝: 1.0.10');
});

test('a new script is asked for its id before it goes up, and one whose id another file holds stays here', async ({ page }) => {
  const server = new FakeServer();
  server.seed('ch1_all.md', `${fixture('ch1-01')}\n---\n\n## 뒷이야기 (\`ch1_after\`)\n\n지문.\n[장면 끝]\n`);
  await server.attach(page);
  await connect(page);
  await page.getByRole('button', { name: '새 대본' }).click();
  await page.getByRole('button', { name: '지문', exact: true }).click();
  await page.locator('.rows textarea').fill('새 지문.');
  await page.locator('.rows textarea').evaluate(e => (e as HTMLTextAreaElement).blur());
  await page.getByRole('button', { name: /^수정 완료/ }).click();
  await expect(page.locator('.toast')).toContainText('대본 ID');
  const info = page.getByRole('dialog', { name: '대본 정보' });
  const head = info.getByLabel('머리말');
  await head.fill((await head.inputValue()).replace('new_script', 'ch1_after'));
  await info.getByRole('button', { name: '머리말 저장' }).click();
  await page.getByRole('button', { name: /^수정 완료/ }).click();
  await expect(page.locator('.toast')).toContainText('대본 ID ch1_after이(가) 서버의 ch1_all.md에 이미 있어');
  expect(server.puts).toEqual([]);
});

const bin = (page: Page, title: string | RegExp) => page.getByRole('list', { name: '서버 대본 목록' }).getByRole('button', { name: title }).and(page.locator('.ib'));

test('deletes a script from the server; its text stays on the device and can go back up', async ({ page }) => {
  const server = new FakeServer();
  const first = server.seed('ch1_intro.md', fixture('ch1-01'));
  server.seed('ch1_overheat.md', fixture('ch1-04'));
  await server.attach(page);
  await connect(page);

  // tapping the bin only asks; 취소 leaves everything
  await bin(page, 'ch1_intro 서버에서 지우기').tap();
  const sheet = page.getByRole('dialog', { name: '서버에서 지우기' });
  await expect(sheet).toContainText('글은 이 기기에 남고');
  await page.screenshot({ path: `${EVIDENCE}2026-12-22-server-delete.jpg`, type: 'jpeg', quality: 80 });
  await sheet.getByRole('button', { name: '취소' }).tap();
  await expect(sheet).toHaveCount(0);
  expect(server.deletes).toEqual([]);

  await bin(page, 'ch1_intro 서버에서 지우기').tap();
  await sheet.getByRole('button', { name: '서버에서 지우기' }).tap();
  await expect(page.locator('.toast')).toContainText('서버에서 지웠습니다');
  expect(server.deletes).toEqual([{ name: 'ch1_intro.md', base: first.etag, ok: true }]);
  expect([...server.files.keys()]).toEqual(['ch1_overheat.md']);
  expect(server.publishes).toBe(1);
  await expect(row(page, 'ch1_intro.md')).toHaveCount(0);
  await expect(page.locator('.pub')).toHaveText('게임에 반영하는 중…');
  const own = page.getByRole('list', { name: '이 기기에만 있는 대본' });
  await expect(own).toContainText('발령');
  await page.screenshot({ path: `${EVIDENCE}2026-12-22-server-deleted.jpg`, type: 'jpeg', quality: 80 });

  // 수정 완료 puts the same text back as a new file
  await own.getByRole('link').tap();
  await page.getByRole('button', { name: /^수정 완료/ }).click();
  await expect(page.locator('.toast').filter({ hasText: '서버에 올리고' })).toBeVisible();
  expect(server.puts).toEqual([{ name: 'ch1_intro.md', base: null, ok: true }]);
  expect(server.files.get('ch1_intro.md')!.md).toBe(first.md);
});

test('does not delete a version uploaded from another device since the list was shown', async ({ page }) => {
  const server = new FakeServer();
  server.seed('ch1_intro.md', fixture('ch1-01'));
  await server.attach(page);
  await connect(page);
  await bin(page, 'ch1_intro 서버에서 지우기').tap();
  const theirs = server.seed('ch1_intro.md', fixture('ch1-01').replace('앉을 데는 없으니까 서서 들어.', '다른 기기의 고침.'));
  await page.getByRole('dialog').getByRole('button', { name: '서버에서 지우기' }).tap();
  await expect(page.locator('.toast')).toContainText('지우지 않았습니다');
  expect(server.files.get('ch1_intro.md')).toEqual(theirs);
  expect(server.publishes).toBe(0);
});
