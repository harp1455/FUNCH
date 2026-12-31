// Playwright: the first launch's content download (critique 34; src/core/firstRun.ts,
// src/scenes/firstDownload.ts, docs/handoff/06-distribution.md §5). With a content server and
// nothing installed, Boot asks before it fetches and says how much; 받기 shows the progress and
// goes on to the title with the release, without a reload; 나중에, 그만 받기 and 계속 start with the
// base content and are not asked again in that session. A failed download is tried again from
// where it stopped. The server is the stand-in of contentServer.ts.
import { expect, test } from '@playwright/test';
import { formatBytes } from '../../src/core/format';
import { SOUND_CUE } from '../../src/ui/soundCue';
import { EVIDENCE, arrive, bootCard, bootView, expectInsideSafe, open, seed, seedSave, state, tap, tapCard, type BaseState } from './game';
import {
  QUIET, TINY, contentLog, emptyPack, fetched, letGo, loads, png, publish, release, serve, textureSize, type ContentState,
} from './contentServer';
import type { Screens } from './screens';

type View = Screens & BaseState & ContentState;

/** Three pictures, each its own bytes: the title's figure (4×6) and two thumbnails (7×2, 5×3). */
const ART = {
  'title_key.png': { data: TINY },
  'thumb_test_01.png': { data: png(7, 2, [60, 160, 120]) },
  'thumb_test_02.png': { data: png(5, 3, [200, 120, 40]) },
};

test('@first the first launch asks with the size; 받기 shows the progress and reaches the title with the release, without a reload', async ({ page }) => {
  const r = release('1.0.2', ART);
  await seed(page, seedSave({ currency: 77 }));
  await serve(page, r.files, { hold: true });
  const loaded = loads(page), log = contentLog(page);
  const errors = await open(page, 'seed=1');

  const ask = await bootCard(page, 'content', 'ask');
  expect(ask.title).toBe('콘텐츠 받기');
  expect(ask.body).toBe(`이야기와 그림을 받습니다. 받을 크기 ${formatBytes(r.bytes)}.`);
  expect(ask.note).toBe('Wi-Fi 연결을 권합니다. 받지 않으면 일부 이야기와 그림이 빠진 채로 시작합니다.');
  expect(ask.buttons.map(b => b.label)).toEqual(['나중에', '받기']);
  expectInsideSafe(await state(page));
  await expect(page.locator('#boot-mark')).toBeHidden();
  expect(await fetched(page)).toEqual(['manifest.json']); // nothing is fetched before the answer
  await page.screenshot({ path: `${EVIDENCE}/first-download-ask.png` });

  await tapCard(page, 'first-get');
  const going = await bootCard(page, 'content', 'downloading');
  expect(going.progress).toEqual({ pct: 0, line: `0 / ${formatBytes(r.bytes)} · 0%` });
  expect(going.buttons.map(b => b.label)).toEqual(['그만 받기']);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/first-download-progress.png` });

  await letGo(page);
  const s = await arrive<View>(page, 'Title');
  expect(loaded.n).toBe(1);
  expect(await textureSize(page, 'title_key')).toEqual({ w: 4, h: 6 });
  expect(s.title!.art).toBe('title_key');
  expect(s.progress?.currency).toBe(77);
  expect(s.contentNote).toBeNull(); // the note is for a release applied over a running game
  await expect(page.locator('#boot-mark')).toBeHidden();
  // The check after the start finds nothing more to do, and nothing is asked on the title.
  await expect.poll(() => log, { timeout: 10_000 }).toEqual([
    'download: staged 1.0.2', 'first run: staged', 'commit: committed 1.0.2', 'check: none',
  ]);
  expect((await state<View>(page)).content).toEqual(QUIET);
  expect((await state<View>(page)).title!.modal).toBeNull();
  expect(errors).toEqual([]);
});

test('@first 나중에 starts with the base content and does not ask again in that session, also after a reload', async ({ page }) => {
  const r = release('1.0.2', ART);
  await seed(page, seedSave());
  await serve(page, r.files);
  const log = contentLog(page);
  const errors = await open(page, 'seed=1&contentAsk=0'); // every later release would be asked about first
  await bootCard(page, 'content', 'ask');
  await tapCard(page, 'first-later');
  let s = await arrive<View>(page, 'Title');
  expect(await textureSize(page, 'title_key')).not.toEqual({ w: 4, h: 6 });
  // The check on the title finds the release again and leaves it alone.
  await expect.poll(() => log.includes('check: update 1.0.2'), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(1500);
  s = await state<View>(page);
  expect(s.content).toMatchObject({ pending: null, available: { version: '1.0.2' }, due: null, downloading: false });
  expect(s.title!.modal).toBeNull();
  expect(await fetched(page)).toEqual(['manifest.json', 'manifest.json']);

  // The same session after a reload of the page: straight to the title.
  await page.reload();
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  await arrive<View>(page, 'Title');
  expect(log.filter(l => l.startsWith('first run'))).toEqual(['first run: skipped', 'first run: skipped']);
  expect(errors).toEqual([]);
});

test('@first a download that fails says so, and 다시 받기 fetches only what is missing', async ({ page }) => {
  const r = release('1.0.2', ART);
  const broken = { ...r.files };
  delete broken[r.url('thumb_test_02.png')];
  await seed(page, seedSave());
  await serve(page, broken);
  const loaded = loads(page);
  const errors = await open(page, 'seed=1');
  await bootCard(page, 'content', 'ask');
  await tapCard(page, 'first-get');
  const failed = await bootCard(page, 'content', 'failed');
  expect(failed.body).toBe('받지 못했습니다. 연결을 확인하고 다시 받아 주세요. 받은 데까지는 남아 있어 이어서 받습니다.');
  expect(failed.buttons.map(b => b.label)).toEqual(['나중에', '다시 받기']);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/first-download-failed.png` });
  const before = (await fetched(page)).length;

  await publish(page, r.files);
  await tapCard(page, 'first-get');
  await arrive<View>(page, 'Title');
  expect((await fetched(page)).slice(before).filter(u => u !== 'manifest.json')).toEqual([r.url('thumb_test_02.png').replace(/^.*\/live\//, '')]);
  expect(await textureSize(page, 'title_key')).toEqual({ w: 4, h: 6 });
  expect(await textureSize(page, 'thumb_test_02')).toEqual({ w: 5, h: 3 });
  expect(loaded.n).toBe(1);
  expect(errors).toEqual([]);
});

test('@first 그만 받기 stops the download and starts with the base content', async ({ page }) => {
  const r = release('1.0.2', ART);
  await seed(page, seedSave());
  await serve(page, r.files, { hold: true });
  const log = contentLog(page);
  const errors = await open(page, 'seed=1');
  await bootCard(page, 'content', 'ask');
  await tapCard(page, 'first-get');
  await bootCard(page, 'content', 'downloading');
  await tapCard(page, 'first-stop');
  await expect.poll(async () => (await bootView(page))?.card?.buttons[0]?.enabled, { timeout: 5_000 }).toBe(false);
  await letGo(page);
  await arrive<View>(page, 'Title');
  expect(log).toContain('download: cancelled 1.0.2');
  expect(log).toContain('first run: skipped');
  expect(await textureSize(page, 'title_key')).not.toEqual({ w: 4, h: 6 });
  await page.waitForTimeout(1200);
  expect((await state<View>(page)).title!.modal).toBeNull(); // not asked again in this session
  expect(errors).toEqual([]);
});

test('@first a server that cannot be reached says so; 다시 시도 asks again and 나중에 reaches the title', async ({ page }) => {
  await seed(page, seedSave());
  await serve(page, {}); // nothing on the server: its list cannot be fetched
  const errors = await open(page, 'seed=1');
  const off = await bootCard(page, 'content', 'offline');
  expect(off.body).toBe('서버에 연결하지 못했습니다. 연결을 확인해 주세요.');
  expect(off.buttons.map(b => b.label)).toEqual(['나중에', '다시 시도']);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/first-download-offline.png` });
  await tapCard(page, 'first-retry');
  await expect.poll(async () => (await fetched(page)).length, { timeout: 5_000 }).toBe(2);
  await bootCard(page, 'content', 'offline');
  await tapCard(page, 'first-later');
  await arrive<View>(page, 'Title');
  expect(errors).toEqual([]);
});

test('@first a release that needs a newer app says so and goes on with 계속', async ({ page }) => {
  await seed(page, seedSave());
  await serve(page, release('1.0.2', ART, { minAppVersion: '99.0.0' }).files);
  const errors = await open(page, 'seed=1');
  const old = await bootCard(page, 'content', 'needAppUpdate');
  expect(old.body).toBe('새 콘텐츠를 받으려면 앱을 먼저 업데이트해야 합니다.');
  expect(old.buttons.map(b => b.label)).toEqual(['계속']);
  expectInsideSafe(await state(page));
  await tapCard(page, 'first-go');
  await arrive<View>(page, 'Title');
  expect(await fetched(page)).not.toContain('pack.json');
  expect(errors).toEqual([]);
});

test('@first a release this app cannot boot with is not installed: it says so, and 계속 starts with the base content', async ({ page }) => {
  // A scene whose script is not in the pack: the game would not boot with it (P-02).
  const bad = { ...emptyPack('1.0.3'), scenes: { test_bad: { id: 'test_bad', kind: 'story', requires: [], script: 'no_such_script', onComplete: {} } } };
  const r = release('1.0.3', ART, { pack: bad });
  await seed(page, seedSave());
  await serve(page, r.files);
  const log = contentLog(page);
  const errors = await open(page, 'seed=1');
  await bootCard(page, 'content', 'ask');
  await tapCard(page, 'first-get');
  const card = await bootCard(page, 'content', 'invalid');
  expect(card.body).toBe('이 버전의 앱에서는 새 콘텐츠를 쓸 수 없습니다.');
  expect(card.buttons.map(b => b.label)).toEqual(['계속']);
  // The pack is checked before any picture is fetched.
  expect((await fetched(page)).filter(u => u.startsWith('art/'))).toEqual([]);
  await tapCard(page, 'first-go');
  await arrive<View>(page, 'Title');
  expect(log).toContain('download: invalid 1.0.3');
  expect(await textureSize(page, 'title_key')).not.toEqual({ w: 4, h: 6 });
  expect(errors).toEqual([]);
});

test('@first a double tap on 받기 does not stop the download it starts', async ({ page }) => {
  const r = release('1.0.2', ART);
  await seed(page, seedSave());
  await serve(page, r.files, { hold: true });
  const log = contentLog(page);
  const errors = await open(page, 'seed=1');
  const ask = await bootCard(page, 'content', 'ask');
  const get = ask.buttons.find(b => b.name === 'first-get')!;
  await page.evaluate((cue) => {
    const w = window as unknown as { __cueTaps: number };
    w.__cueTaps = 0;
    window.__phaserGame!.events.on(cue, (key: string) => { if (key === 'ui.tap') w.__cueTaps++; });
  }, SOUND_CUE);
  // 그만 받기 is drawn where 받기 was; the second tap lands there a few frames later.
  await tap(page, get.rect);
  await page.waitForTimeout(90);
  await tap(page, get.rect);
  await page.waitForTimeout(800);
  const going = await bootCard(page, 'content', 'downloading');
  expect(going.body).toBe('이야기와 그림을 받고 있습니다.'); // not 받던 파일까지만 받고 멈춥니다.
  // The second tap, which the card did not take yet, asks for no tap sound either (the card comes
  // before Boot's sound player listens, so the asks are counted from the event itself).
  expect(await page.evaluate(() => (window as unknown as { __cueTaps: number }).__cueTaps)).toBe(1);
  await letGo(page);
  await arrive<View>(page, 'Title');
  expect(log).toContain('first run: staged');
  expect(await textureSize(page, 'title_key')).toEqual({ w: 4, h: 6 });
  expect(errors).toEqual([]);
});
