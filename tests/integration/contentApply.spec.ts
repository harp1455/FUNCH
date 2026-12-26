// Playwright: a content release found while the game runs (critique 34, 35; src/core/contentApply.ts,
// src/scenes/contentWatch.ts, src/scenes/contentPopup.ts, docs/handoff/06-distribution.md §5).
// The game never changes under the player: a small release is fetched without a word on the title
// or the lobby, a large one is asked about first with its size (?contentAsk=0 here), and a fetched
// one asks 지금 적용 / 다음에 켤 때. 지금 적용 saves, reloads the page once and comes back to the
// same screen with the note "새 콘텐츠를 적용했어요"; 다음에 켤 때 changes nothing until the next
// launch. A battle or a run is never interrupted: the release waits for the lobby.
// The checks repeat while the game runs (src/core/updateWatch.ts; ?updateEvery and ?updateGap
// shorten them here). The device already has content (game.ts seedPack), so the first-run screen
// (firstRun.spec.ts) is not in the way; the server is the stand-in of contentServer.ts.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { formatBytes } from '../../src/core/format';
import { EVIDENCE, arrive, expectInsideSafe, hold, open, seed, seedPack, seedSave, state, tap, type BaseState } from './game';
import {
  NOTE, QUIET, TINY, contentLog, emptyPack, fetched, letGo, loads, publish, release, serve, textureSize, type ContentState,
} from './contentServer';
import { takeFirst } from './play';
import type { ContentPopupView, Screens } from './screens';

const characters = JSON.parse(readFileSync(resolve('data/base/characters.json'), 'utf8')) as Record<string, { joins?: unknown[] }>;
/** Characters who are with the player from the start (as run.spec.ts picks its party). */
const roster = Object.keys(characters).filter(id => !characters[id].joins?.length);
const appUpdateUrl = (JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as { meta: { appUpdateUrl: string } }).meta.appUpdateUrl;

type View = Screens & BaseState & ContentState;

/** What the device has before the test: release 1.0.1, with nothing in it. */
const installed = (page: Page): Promise<void> => seedPack(page, emptyPack('1.0.1'));
/** A release that changes the title's figure. */
const next = (version = '1.0.2') => release(version, { 'title_key.png': { data: TINY } });

/** window.game.state, or null while the page is between documents (a reload under way). */
const stateNow = (page: Page): Promise<View | null> => page.evaluate(() => (window.game?.state ?? null) as View | null).catch(() => null);

/** The content popup of the screen that is up, or null. */
const popupNow = async (page: Page): Promise<ContentPopupView | null> => {
  const s = await stateNow(page);
  return s?.title?.content ?? s?.lobby?.content ?? null;
};

/** Waits for the content popup to reach `phase`, then returns what it shows. */
async function popup(page: Page, phase: ContentPopupView['phase']): Promise<ContentPopupView> {
  await expect.poll(async () => (await popupNow(page))?.phase ?? null, { timeout: 15_000 }).toBe(phase);
  // Its buttons answer once it has opened.
  await expect.poll(async () => (await popupNow(page))?.action.enabled ?? false, { timeout: 5_000 }).toBe(phase !== 'downloading');
  return (await popupNow(page))!;
}

/** Waits until no content popup is open on the title. */
const closed = (page: Page): Promise<void> =>
  expect.poll(async () => {
    const s = await stateNow(page);
    return s?.title ? s.title.modal : 'no title';
  }, { timeout: 5_000 }).toBeNull();

test('@dist a small release is fetched without a word; the title asks, and 지금 적용 reloads once with a note', async ({ page }) => {
  const r = next();
  await installed(page);
  await seed(page, seedSave({ currency: 77 }));
  await serve(page, r.files);
  const loaded = loads(page), log = contentLog(page);
  const errors = await open(page, 'seed=1');
  await arrive<View>(page, 'Title');
  const ask = await popup(page, 'ready');
  expect(ask).toMatchObject({
    title: '새 콘텐츠를 받았습니다',
    status: '지금 적용하면 화면을 한 번 새로 고칩니다. 진행 상황은 그대로입니다.',
    action: { label: '지금 적용' }, other: { label: '다음에 켤 때' },
  });
  let s = await state<View>(page);
  expect(s.title!.modal).toBe('content');
  expect(s.content).toEqual({ pending: '1.0.2', available: null, due: 'ready', downloading: false });
  expectInsideSafe(s);
  // Nothing has changed on the screen yet.
  expect(loaded.n).toBe(1);
  expect(await textureSize(page, 'title_key')).not.toEqual({ w: 4, h: 6 });
  await page.screenshot({ path: `${EVIDENCE}/content-ready-title.png` });

  await tap(page, ask.action.rect);
  await expect.poll(() => loaded.n, { timeout: 15_000 }).toBe(2);
  await expect(page.locator('#content-note')).toHaveText(NOTE);
  await expect.poll(async () => (await stateNow(page))?.title?.ready ?? false, { timeout: 10_000 }).toBe(true);
  if (await page.locator('#content-note').isVisible()) await page.screenshot({ path: `${EVIDENCE}/content-applied-title.png` });
  s = await state<View>(page);
  expect(s.scene).toBe('Title');
  expect(s.contentNote).toBe('1.0.2');
  expect(await textureSize(page, 'title_key')).toEqual({ w: 4, h: 6 });
  expect(s.title!.art).toBe('title_key');
  expect(s.progress?.currency).toBe(77); // the save came through the reload
  // Once: the reloaded launch finds the release installed, and asks nothing more.
  await expect.poll(() => log, { timeout: 10_000 }).toEqual([
    'check: update 1.0.2', 'download: staged 1.0.2', 'commit: committed 1.0.2', 'check: none',
  ]);
  await page.waitForTimeout(2000);
  expect(loaded.n).toBe(2);
  s = await state<View>(page);
  expect(s.content).toEqual(QUIET);
  expect(s.title!.modal).toBeNull();
  await expect(page.locator('#content-note')).toHaveCount(0, { timeout: 5_000 });
  expect(errors).toEqual([]);
});

test('@dist 다음에 켤 때 changes nothing now; the next launch has the release, without a note', async ({ page }) => {
  await installed(page);
  await seed(page, seedSave());
  await serve(page, next().files);
  const loaded = loads(page), log = contentLog(page);
  const errors = await open(page, 'seed=1');
  await arrive<View>(page, 'Title');
  const ask = await popup(page, 'ready');
  await tap(page, ask.other!.rect);
  await closed(page);
  await page.waitForTimeout(1500); // not asked again, and nothing reloads
  let s = await state<View>(page);
  expect(s.title!.modal).toBeNull();
  expect(s.content).toEqual({ pending: '1.0.2', available: null, due: null, downloading: false });
  expect(loaded.n).toBe(1);
  expect(await textureSize(page, 'title_key')).not.toEqual({ w: 4, h: 6 });

  // The next launch (here: the page loaded again) starts with the release.
  await page.reload();
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  s = await arrive<View>(page, 'Title');
  expect(await textureSize(page, 'title_key')).toEqual({ w: 4, h: 6 });
  expect(s.contentNote).toBeNull();
  await expect(page.locator('#content-note')).toHaveCount(0);
  expect(log).toContain('commit: committed 1.0.2');
  expect(errors).toEqual([]);
});

test('@dist a large release asks first with its size; 받기 shows the progress, then asks to apply', async ({ page }) => {
  const r = next();
  await installed(page);
  await seed(page, seedSave());
  await serve(page, r.files, { hold: true });
  const loaded = loads(page);
  const errors = await open(page, 'seed=1&contentAsk=0');
  await arrive<View>(page, 'Title');
  const ask = await popup(page, 'offer');
  expect(ask).toMatchObject({
    title: '새 콘텐츠가 있습니다',
    status: `받을 크기 ${formatBytes(r.bytes)}. 받는 동안 잠시 기다려 주세요.`,
    action: { label: '받기' }, other: { label: '나중에' },
  });
  expectInsideSafe(await state(page));
  expect(await fetched(page)).toEqual(['manifest.json']); // nothing is fetched before the answer
  await page.screenshot({ path: `${EVIDENCE}/content-offer-title.png` });

  await tap(page, ask.action.rect);
  const going = await popup(page, 'downloading');
  expect(going).toMatchObject({ status: `0 / ${formatBytes(r.bytes)} · 0%`, pct: 0, action: { label: '받는 중', enabled: false }, other: { label: '그만 받기', enabled: true } });
  expect((await state<View>(page)).content).toMatchObject({ downloading: true, due: null });
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/content-downloading-title.png` });

  await letGo(page);
  const ready = await popup(page, 'ready');
  expect(ready).toMatchObject({ title: '새 콘텐츠를 받았습니다', pct: 100, action: { label: '지금 적용' }, other: { label: '다음에 켤 때' } });
  expect(loaded.n).toBe(1);
  await tap(page, ready.action.rect);
  await expect.poll(() => loaded.n, { timeout: 15_000 }).toBe(2);
  await expect(page.locator('#content-note')).toHaveText(NOTE);
  await expect.poll(async () => (await stateNow(page))?.title?.ready ?? false, { timeout: 10_000 }).toBe(true);
  expect(await textureSize(page, 'title_key')).toEqual({ w: 4, h: 6 });
  expect(errors).toEqual([]);
});

test('@dist 나중에 leaves a large release alone for the session; 그만 받기 stops a fetch that runs', async ({ page }) => {
  await installed(page);
  await seed(page, seedSave());
  await serve(page, next().files, { hold: true });
  const loaded = loads(page), log = contentLog(page);
  // The check runs again every 700 ms: the release is found again and again.
  const errors = await open(page, 'seed=1&contentAsk=0&updateEvery=700');
  await arrive<View>(page, 'Title');
  let ask = await popup(page, 'offer');
  await tap(page, ask.action.rect);
  const going = await popup(page, 'downloading');
  await tap(page, going.other!.rect);
  await expect.poll(async () => (await popupNow(page))?.other?.enabled ?? null, { timeout: 5_000 }).toBe(false);
  await letGo(page);
  await closed(page);
  expect(log).toContain('download: cancelled 1.0.2');
  // Stopped is put off: later checks find the release and do not ask.
  const checks = log.filter(l => l.startsWith('check')).length;
  await expect.poll(() => log.filter(l => l.startsWith('check')).length, { timeout: 10_000 }).toBeGreaterThanOrEqual(checks + 2);
  let s = await state<View>(page);
  expect(s.title!.modal).toBeNull();
  expect(s.content).toMatchObject({ pending: null, available: { version: '1.0.2' }, due: null, downloading: false });

  // A newer release is another question; 나중에 puts that one off too.
  await publish(page, next('1.0.3').files);
  ask = await popup(page, 'offer');
  await tap(page, ask.other!.rect);
  await closed(page);
  const after = log.filter(l => l.startsWith('check')).length;
  await expect.poll(() => log.filter(l => l.startsWith('check')).length, { timeout: 10_000 }).toBeGreaterThanOrEqual(after + 2);
  s = await state<View>(page);
  expect(s.title!.modal).toBeNull();
  expect(log.filter(l => l.startsWith('download'))).toEqual(['download: cancelled 1.0.2']);
  expect(loaded.n).toBe(1);
  expect(await textureSize(page, 'title_key')).not.toEqual({ w: 4, h: 6 });
  expect(errors).toEqual([]);
});

test('@dist a release found during a run waits for the lobby; 지금 적용 there comes back to the lobby', async ({ page }) => {
  test.setTimeout(90_000);
  await installed(page);
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: [roster[0]], currency: 55 }));
  await serve(page, next().files);
  const loaded = loads(page), log = contentLog(page);
  const errors = await open(page, 'scene=Run&seed=1');
  await takeFirst(page); // the hunt opens on an augment pick
  let s = await arrive<View>(page, 'Run');
  await expect.poll(async () => (await state<View>(page)).content?.available?.version ?? null, { timeout: 10_000 }).toBe('1.0.2');
  await page.waitForTimeout(1200); // the run is never interrupted, and nothing is fetched under it
  expect(await fetched(page)).toEqual(['manifest.json']);
  expect((await state<View>(page)).scene).toBe('Run');
  await hold(page, s.run!.abandon.rect, () => expect.poll(async () => (await state<View>(page)).scene, { timeout: 15_000 }).toBe('Result'));
  s = await arrive<View>(page, 'Result');
  await page.waitForTimeout(1200); // nor the result
  expect(await fetched(page)).toEqual(['manifest.json']);
  await tap(page, s.result!.cta.rect);
  await arrive<View>(page, 'Lobby');
  const ask = await popup(page, 'ready');
  expect((await state<View>(page)).lobby!.modal).toBe('content');
  expectInsideSafe(await state(page));
  expect(loaded.n).toBe(1);
  await tap(page, ask.action.rect);
  await expect.poll(() => loaded.n, { timeout: 15_000 }).toBe(2);
  await expect(page.locator('#content-note')).toHaveText(NOTE);
  await expect.poll(async () => (await stateNow(page))?.lobby?.ready ?? false, { timeout: 10_000 }).toBe(true);
  s = await state<View>(page);
  expect(s.scene).toBe('Lobby'); // back where it was, not the address's scene=Run
  expect(s.contentNote).toBe('1.0.2');
  expect(s.progress?.currency).toBe(55);
  expect(await textureSize(page, 'title_key')).toEqual({ w: 4, h: 6 });
  await expect.poll(() => log.at(-1), { timeout: 10_000 }).toBe('check: none');
  await page.waitForTimeout(1500);
  expect(loaded.n).toBe(2);
  expect(errors).toEqual([]);
});

test('@dist a release published while the game is open is found by a later check and asked about on the title', async ({ page }) => {
  await installed(page);
  await seed(page, seedSave());
  await serve(page, {}); // nothing published yet
  const loaded = loads(page), log = contentLog(page);
  const errors = await open(page, 'seed=1&updateEvery=700');
  await arrive<View>(page, 'Title');
  await expect.poll(() => log.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
  expect(new Set(log)).toEqual(new Set(['check: offline']));
  expect((await state<View>(page)).title!.modal).toBeNull();
  await publish(page, next('1.0.3').files);
  const ask = await popup(page, 'ready');
  expect(log).toContain('download: staged 1.0.3');
  expect(loaded.n).toBe(1);
  await tap(page, ask.action.rect);
  await expect.poll(() => loaded.n, { timeout: 10_000 }).toBe(2);
  await expect(page.locator('#content-note')).toHaveText(NOTE);
  await expect.poll(async () => (await stateNow(page))?.title?.ready ?? false, { timeout: 10_000 }).toBe(true);
  const s = await state<View>(page);
  expect(s.contentNote).toBe('1.0.3');
  expect(await textureSize(page, 'title_key')).toEqual({ w: 4, h: 6 });
  await page.waitForTimeout(2000); // the checks go on (the page's server is empty again): nothing more happens
  expect(loaded.n).toBe(2);
  expect((await state<View>(page)).title!.modal).toBeNull();
  expect(errors).toEqual([]);
});

test('@dist a release that fails is tried three times in a launch, then left; a good one after it is fetched', async ({ page }) => {
  await installed(page);
  await seed(page, seedSave());
  await serve(page, {});
  const loaded = loads(page), log = contentLog(page);
  // Checks only at launch and on coming back (the interval is longer than the test).
  const errors = await open(page, 'seed=1&updateEvery=600000&updateGap=300');
  await arrive<View>(page, 'Title');
  await expect.poll(() => log, { timeout: 10_000 }).toEqual(['check: offline']);
  const back = (): Promise<void> => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  // A broken release: its picture does not match the manifest.
  await publish(page, release('1.0.4', { 'title_key.png': { data: Buffer.from('not the picture'), listed: TINY } }).files);
  const tried = ['check: update 1.0.4', 'download: failed 1.0.4'];
  for (let i = 1; i <= 3; i++) {
    await page.waitForTimeout(400);
    await back();
    await expect.poll(() => log, { timeout: 5_000 }).toEqual(['check: offline', ...Array.from({ length: i }, () => tried).flat()]);
  }
  // Left for this launch: the next check sees it and fetches nothing. Nothing was asked.
  await page.waitForTimeout(400);
  await back();
  await expect.poll(() => log.length, { timeout: 5_000 }).toBe(8);
  await page.waitForTimeout(800);
  expect(log.slice(7)).toEqual(['check: update 1.0.4']);
  let s = await state<View>(page);
  expect(s.content).toEqual(QUIET);
  expect(s.title!.modal).toBeNull();
  expect(loaded.n).toBe(1);
  // A good release next: found on the next return and fetched.
  await publish(page, next('1.0.5').files);
  await page.waitForTimeout(400);
  await back();
  const ask = await popup(page, 'ready');
  expect(log.slice(8)).toEqual(['check: update 1.0.5', 'download: staged 1.0.5']);
  await tap(page, ask.action.rect);
  await expect.poll(() => loaded.n, { timeout: 10_000 }).toBe(2);
  await expect.poll(async () => (await stateNow(page))?.title?.ready ?? false, { timeout: 10_000 }).toBe(true);
  s = await state<View>(page);
  expect(s.contentNote).toBe('1.0.5');
  expect(errors).toEqual([]);
});

test('@dist a release this app cannot boot with is never installed, and nothing is asked', async ({ page }) => {
  // A scene whose script is not in the pack (P-02).
  const bad = { ...emptyPack('1.0.2'), scenes: { test_bad: { id: 'test_bad', kind: 'story', requires: [], script: 'no_such_script', onComplete: {} } } };
  await installed(page);
  await seed(page, seedSave());
  await serve(page, release('1.0.2', { 'title_key.png': { data: TINY } }, { pack: bad }).files);
  const loaded = loads(page), log = contentLog(page);
  const errors = await open(page, 'seed=1&updateEvery=600000&updateGap=300');
  await arrive<View>(page, 'Title');
  await expect.poll(() => log, { timeout: 10_000 }).toEqual(['check: update 1.0.2', 'download: invalid 1.0.2']);
  // Given up at once: coming back checks, and does not fetch it again.
  await page.waitForTimeout(400);
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await expect.poll(() => log.length, { timeout: 5_000 }).toBe(3);
  await page.waitForTimeout(800);
  expect(log.slice(2)).toEqual(['check: update 1.0.2']);
  const s = await state<View>(page);
  expect(s.content).toEqual(QUIET);
  expect(s.title!.modal).toBeNull();
  expect((await fetched(page)).filter(u => u.startsWith('art/'))).toEqual([]); // the pack is checked before any picture
  expect(loaded.n).toBe(1);
  expect(errors).toEqual([]);
});

test('@dist the app update offer waits behind the content question', async ({ page }) => {
  // A stand-in updater with a newer build (window.__funchUpdater, as update.spec.ts sets it). Its
  // latest.json answers once the test lets it (window.__appGo), so the content question is up first.
  await page.addInitScript((url: string) => {
    const latest = { build: 99, version: '0.1.0', commit: 'abc1234', apk: 'funch-99.apk', sha256: 'ab'.repeat(32), size: 4_200_000 };
    const w = window as unknown as Record<string, unknown>;
    const go = new Promise<void>((r) => { w.__appGo = r; });
    w.__funchUpdater = {
      installedBuild: async () => 1,
      canInstall: async () => true,
      fetchText: async (asked: string) => {
        if (asked !== url) throw new Error(`not the release's latest.json: ${asked}`);
        await go;
        return JSON.stringify(latest);
      },
      download: async () => undefined,
      install: async () => undefined,
      openInstallSettings: async () => undefined,
    };
  }, appUpdateUrl);
  await installed(page);
  await seed(page, seedSave());
  await serve(page, next().files);
  const errors = await open(page, 'seed=1');
  await arrive<View>(page, 'Title');
  const ask = await popup(page, 'ready');
  await page.evaluate(() => (window as unknown as { __appGo: () => void }).__appGo());
  await page.waitForTimeout(1200); // the app update is known by now, and waits
  let s = await state<View>(page);
  expect(s.title!.modal).toBe('content');
  expect(s.title!.update).toBeNull();
  await tap(page, ask.other!.rect);
  await expect.poll(async () => (await state<View>(page)).title!.modal, { timeout: 5_000 }).toBe('update');
  s = await state<View>(page);
  expect(s.title!.content).toBeNull();
  expect(s.title!.update).not.toBeNull();
  expect(errors).toEqual([]);
});
