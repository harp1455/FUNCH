// Playwright: the app (APK) update offer on the title (src/core/appUpdate.ts, src/scenes/updatePopup.ts).
// The page is the web build, which has no updater of its own; an init script puts a stand-in in
// window.__funchUpdater (src/platform/appUpdate.ts reads it first), so nothing leaves the machine:
// latest.json comes from the stand-in, the "download" reports half of the APK's size and waits
// until the test lets it finish (window.__upd.release()) or the popup stops it (cancel), and
// installs, stops and setting visits are only counted.
// The popup asks first (spec 2026-12-26-first-run-and-content-download §3.7): it opens in `offer`
// with the size, 받기 starts the download, and 나중에 during a download stops it.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, open, seed, seedSave, state as stateOf, tap } from './game';
import type { Screens } from './screens';

type State = Screens;
const UPDATE_URL = (JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as { meta: { appUpdateUrl: string } }).meta.appUpdateUrl;
const state = (page: Page): Promise<State> => stateOf<State>(page);
const arrive = (page: Page): Promise<State> => arriveAt<State>(page, 'Title');
const update = async (page: Page) => (await state(page)).title?.update ?? null;

/** What the stand-in was asked to do. */
type Log = { fetched: string[]; downloads: { url: string; sha256: string }[]; cancels: number; installs: number; settings: number; asked: number };

const SHA = 'ab'.repeat(32);
/** latest.json as the release workflow writes it, for build 99. */
const LATEST = { build: 99, version: '0.1.0', commit: 'abc1234', apk: 'funch-99.apk', sha256: SHA, size: 4_200_000 };

type Stub = {
  /** The installed build. */
  installed: number;
  /** latest.json's text (an object is written as JSON). */
  latest: object | string;
  /** Whether Android allows FUNCH to install (until openInstallSettings turns it on). */
  canInstall: boolean;
  /** How many downloads fail before one works. */
  failDownloads?: number;
  /** The phone does not open the install setting (openInstallSettings rejects). */
  settingShut?: boolean;
  /** canInstall() answers only when the test says so (window.__upd.answer()). */
  holdCanInstall?: boolean;
  /** The updater has no cancel (it is optional): 나중에 cannot stop a download that runs. */
  noCancel?: boolean;
};

/** Puts the stand-in updater in the page before the game loads. */
async function stubUpdater(page: Page, o: Stub): Promise<void> {
  await page.addInitScript(({ o, size }: { o: Stub; size: number }) => {
    const log = { fetched: [] as string[], downloads: [] as { url: string; sha256: string }[], cancels: 0, installs: 0, settings: 0, asked: 0 };
    let release = (): void => {};
    let stop = (): void => {};
    let canInstall = o.canInstall, fails = o.failDownloads ?? 0, latest = o.latest;
    const waiting: (() => void)[] = [];
    const w = window as unknown as Record<string, unknown>;
    w.__upd = {
      log, release: () => release(), answer: () => waiting.splice(0).forEach(r => r()),
      setLatest: (v: object | string) => { latest = v; },
    };
    const updater: Record<string, unknown> = {
      installedBuild: async () => o.installed,
      canInstall: async () => {
        log.asked++;
        if (o.holdCanInstall) await new Promise<void>(r => { waiting.push(r); });
        return canInstall;
      },
      fetchText: async (url: string) => {
        log.fetched.push(url);
        return typeof latest === 'string' ? latest : JSON.stringify(latest);
      },
      download: async (url: string, sha256: string, onProgress: (done: number, total: number) => void) => {
        log.downloads.push({ url, sha256 });
        onProgress(size / 2, size);
        const stopped = await new Promise<boolean>(r => { release = () => r(false); stop = () => r(true); });
        // The plugin's download rejects when cancel cuts it.
        if (stopped) throw new Error('test: download stopped');
        if (fails > 0) {
          fails--;
          throw new Error('test: download failed');
        }
        onProgress(size, size);
      },
      install: async () => { log.installs++; },
      // The player turns the setting on and comes back.
      openInstallSettings: async () => {
        log.settings++;
        if (o.settingShut) throw new Error('test: no such setting');
        canInstall = true;
      },
    };
    if (!o.noCancel) updater.cancel = async () => { log.cancels++; stop(); };
    w.__funchUpdater = updater;
  }, { o, size: LATEST.size });
}

const log = (page: Page): Promise<Log> => page.evaluate(() => (window as unknown as { __upd: { log: Log } }).__upd.log);
const release = (page: Page): Promise<void> => page.evaluate(() => (window as unknown as { __upd: { release(): void } }).__upd.release());
/** Publishes a new latest.json on the stand-in release while the game runs. */
const setLatest = (page: Page, v: object): Promise<void> =>
  page.evaluate(x => (window as unknown as { __upd: { setLatest(v: object): void } }).__upd.setLatest(x), v);
/** Lets every pending canInstall() answer. */
const answer = (page: Page): Promise<void> => page.evaluate(() => (window as unknown as { __upd: { answer(): void } }).__upd.answer());

/** Waits for the popup to reach `phase`, then returns what it shows. */
async function phase(page: Page, p: string) {
  await expect.poll(async () => (await update(page))?.phase).toBe(p);
  return (await update(page))!;
}

/** Waits for the popup's question, presses 받기 and returns the popup once it is downloading. */
async function accept(page: Page) {
  const asked = await phase(page, 'offer');
  expect(asked.action).toMatchObject({ enabled: true, label: '받기' });
  await tap(page, asked.action.rect);
  return phase(page, 'downloading');
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@flow a newer build is offered with its size, and nothing is downloaded before 받기', async ({ page }) => {
  await stubUpdater(page, { installed: 5, latest: LATEST, canInstall: true });
  const errors = await open(page);
  await arrive(page);
  await expect.poll(async () => (await state(page)).title?.modal).toBe('update');
  const asked = await phase(page, 'offer');
  expect(asked).toMatchObject({ installed: 5, build: 99, size: LATEST.size, pct: 0, action: { enabled: true, label: '받기' } });
  expect(asked.status).toBe('새 버전(빌드 99)이 있습니다. 받을 크기 4.0 MB.');
  expectInsideSafe(await state(page));
  // The question waits: the list was read, the APK is not touched.
  await page.waitForTimeout(600);
  expect((await update(page))?.phase).toBe('offer');
  expect(await log(page)).toMatchObject({ fetched: [UPDATE_URL], downloads: [], cancels: 0 });
  await page.screenshot({ path: `${EVIDENCE}/update-offer.png` });

  // 나중에 on the question: nothing was started, so nothing is stopped, and the game goes on.
  await tap(page, asked.later);
  await expect.poll(async () => (await state(page)).title?.modal ?? null).toBeNull();
  expect(await update(page)).toBeNull();
  await tap(page, (await state(page)).title!.targets.start);
  await expect.poll(async () => (await state(page)).title?.modal).toBe('name');
  expect(await log(page)).toMatchObject({ downloads: [], cancels: 0, installs: 0 });
  expect(errors).toEqual([]);
});

test('@flow 받기 downloads the build, showing how much has come, and Android\'s installer opens', async ({ page }) => {
  await stubUpdater(page, { installed: 5, latest: LATEST, canInstall: true });
  const errors = await open(page);
  await arrive(page);
  await expect.poll(async () => (await state(page)).title?.modal).toBe('update');
  const u = await accept(page);
  expect(u).toMatchObject({ installed: 5, build: 99, pct: 50, action: { enabled: false, label: '받는 중' } });
  expect(u.status).toBe('새 버전(빌드 99)을 받고 있습니다 · 50% (2.0 / 4.0 MB)');
  expectInsideSafe(await state(page));
  expect(await log(page)).toMatchObject({
    fetched: [UPDATE_URL],
    downloads: [{ url: 'https://github.com/harp1455/FUNCH/releases/download/game-latest/funch-99.apk', sha256: SHA }],
  });
  await page.screenshot({ path: `${EVIDENCE}/update-downloading.png` });

  await release(page);
  const done = await phase(page, 'installing');
  expect(done).toMatchObject({ pct: 100, action: { enabled: true, label: '설치 화면 다시 열기' } });
  expect(done.status).toContain("'업데이트'를 누르세요");
  expect((await log(page)).installs).toBe(1);
  await page.screenshot({ path: `${EVIDENCE}/update-installing.png` });

  // Back from the installer without updating: the button opens it again.
  await tap(page, done.action.rect);
  await expect.poll(async () => (await log(page)).installs).toBe(2);

  // 나중에 closes it and the game goes on (a first run: the name entry opens).
  await tap(page, done.later);
  await expect.poll(async () => (await state(page)).title?.modal ?? null).toBeNull();
  expect(await update(page)).toBeNull();
  await tap(page, (await state(page)).title!.targets.start);
  await expect.poll(async () => (await state(page)).title?.modal).toBe('name');
  expect(errors).toEqual([]);
});

test('@flow when Android does not allow FUNCH to install yet, 설정 열기 then 설치', async ({ page }) => {
  await stubUpdater(page, { installed: 5, latest: LATEST, canInstall: false });
  const errors = await open(page);
  await arrive(page);
  await accept(page);
  await release(page);
  const ready = await phase(page, 'ready');
  expect(ready.action).toMatchObject({ enabled: true, label: '설정 열기' });
  expect(ready.status).toContain("'이 출처 허용'");
  expect((await log(page)).installs).toBe(0);
  await page.screenshot({ path: `${EVIDENCE}/update-allow-source.png` });

  await tap(page, ready.action.rect);
  await expect.poll(async () => (await update(page))?.action.label).toBe('설치');
  expect((await log(page)).settings).toBe(1);
  await tap(page, (await update(page))!.action.rect);
  await phase(page, 'installing');
  expect((await log(page)).installs).toBe(1);
  expect(errors).toEqual([]);
});

test('@flow when the phone does not open the install setting, the popup says where it is and 설치 stays', async ({ page }) => {
  await stubUpdater(page, { installed: 5, latest: LATEST, canInstall: false, settingShut: true });
  const errors = await open(page);
  await arrive(page);
  await accept(page);
  await release(page);
  await tap(page, (await phase(page, 'ready')).action.rect);
  await expect.poll(async () => (await update(page))?.action).toMatchObject({ label: '설치', enabled: true });
  expect((await update(page))!.status).toContain('출처를 알 수 없는 앱 설치');
  await page.screenshot({ path: `${EVIDENCE}/update-setting-shut.png` });
  // Still not allowed: 설치 asks again instead of opening an installer.
  await tap(page, (await update(page))!.action.rect);
  await expect.poll(async () => (await update(page))?.action.label).toBe('설정 열기');
  expect((await log(page)).installs).toBe(0);
  expect(errors).toEqual([]);
});

test('@flow a failed download offers 다시 받기, and the second one installs', async ({ page }) => {
  await stubUpdater(page, { installed: 5, latest: LATEST, canInstall: true, failDownloads: 1 });
  const errors = await open(page);
  await arrive(page);
  await accept(page);
  await release(page);
  const failed = await phase(page, 'failed');
  expect(failed.action).toMatchObject({ enabled: true, label: '다시 받기' });
  expect(failed.status).toContain('받지 못했습니다');
  await page.screenshot({ path: `${EVIDENCE}/update-failed.png` });

  await tap(page, failed.action.rect);
  const again = await phase(page, 'downloading');
  expect(again.status).toBe('새 버전(빌드 99)을 받고 있습니다 · 50% (2.0 / 4.0 MB)');
  expect((await log(page)).downloads).toHaveLength(2);
  await release(page);
  await phase(page, 'installing');
  expect(await log(page)).toMatchObject({ installs: 1, cancels: 0 });
  expect(errors).toEqual([]);
});

test('@flow 나중에 during the download stops it without calling it a failure, and a later offer downloads again', async ({ page }) => {
  await stubUpdater(page, { installed: 5, latest: LATEST, canInstall: true });
  const warnings: string[] = [];
  page.on('console', m => { if (m.type() === 'warning') warnings.push(m.text()); });
  const errors = await open(page, 'updateEvery=600');
  await arrive(page);
  const u = await accept(page);
  expect((await log(page)).cancels).toBe(0);
  await tap(page, u.later);
  await expect.poll(async () => (await log(page)).cancels).toBe(1);
  await expect.poll(async () => (await state(page)).title?.modal ?? null).toBeNull();
  // The stopped download rejects in the stand-in as it does in the plugin: no 받지 못했습니다, no warning, no installer.
  await page.waitForTimeout(300);
  expect((await state(page)).title?.modal ?? null).toBeNull();
  expect(warnings.filter(w => w.includes('app update'))).toEqual([]);
  expect(await log(page)).toMatchObject({ installs: 0, cancels: 1 });

  // A newer build is offered while the game is open: it asks again and 받기 downloads from the start.
  await setLatest(page, { ...LATEST, build: 100, apk: 'funch-100.apk' });
  await expect.poll(async () => (await update(page))?.build ?? null, { timeout: 5_000 }).toBe(100);
  expect((await phase(page, 'offer')).status).toBe('새 버전(빌드 100)이 있습니다. 받을 크기 4.0 MB.');
  expect((await log(page)).downloads).toHaveLength(1);
  const next = await accept(page);
  expect(next).toMatchObject({ build: 100, pct: 50 });
  expect((await log(page)).downloads.map(d => d.url)).toEqual([
    'https://github.com/harp1455/FUNCH/releases/download/game-latest/funch-99.apk',
    'https://github.com/harp1455/FUNCH/releases/download/game-latest/funch-100.apk',
  ]);
  await release(page);
  await phase(page, 'installing');
  expect(await log(page)).toMatchObject({ installs: 1, cancels: 1 });
  expect(errors).toEqual([]);
});

// Updater.cancel is optional (a stand-in may have none): 나중에 still closes the offer, and the
// download that runs on to its end opens no installer.
test('@flow 나중에 during the download closes the offer for this launch, also with an updater that cannot stop', async ({ page }) => {
  await stubUpdater(page, { installed: 5, latest: LATEST, canInstall: true, noCancel: true });
  const errors = await open(page);
  await arrive(page);
  const u = await accept(page);
  await tap(page, u.later);
  await expect.poll(async () => (await state(page)).title?.modal ?? null).toBeNull();
  await release(page);
  await page.waitForTimeout(300);
  expect((await state(page)).title?.modal ?? null).toBeNull();
  expect((await log(page)).installs).toBe(0);
  await tap(page, (await state(page)).title!.targets.start);
  await expect.poll(async () => (await state(page)).title?.modal).toBe('name');
  expect(errors).toEqual([]);
});

// Review A-03: 나중에 while Android was being asked whether FUNCH may install still opened the
// installer once the answer came, and a second tap in that moment opened it twice.
test('@flow 나중에 while Android is asked whether FUNCH may install opens no installer (A-03)', async ({ page }) => {
  await stubUpdater(page, { installed: 5, latest: LATEST, canInstall: true, holdCanInstall: true });
  const errors = await open(page);
  await arrive(page);
  await accept(page);
  await release(page);
  await expect.poll(async () => (await log(page)).asked).toBe(1);
  await tap(page, (await update(page))!.later);
  await expect.poll(async () => (await state(page)).title?.modal ?? null).toBeNull();
  await answer(page);
  await page.waitForTimeout(300);
  // The download was already in: nothing to stop, and no installer.
  expect(await log(page)).toMatchObject({ installs: 0, cancels: 0 });
  await tap(page, (await state(page)).title!.targets.start);
  await expect.poll(async () => (await state(page)).title?.modal).toBe('name');
  expect(errors).toEqual([]);
});

test('@flow while Android is asked, the action waits, so the installer opens once (A-03)', async ({ page }) => {
  await stubUpdater(page, { installed: 5, latest: LATEST, canInstall: true, holdCanInstall: true });
  const errors = await open(page);
  await arrive(page);
  await accept(page);
  await release(page);
  await expect.poll(async () => (await log(page)).asked).toBe(1);
  const asking = (await update(page))!;
  expect(asking.action.enabled).toBe(false);
  await tap(page, asking.action.rect);
  await answer(page);
  await phase(page, 'installing');
  await page.waitForTimeout(300);
  expect(await log(page)).toMatchObject({ asked: 1, installs: 1 });
  expect(errors).toEqual([]);
});

for (const [name, stub] of [
  ['the installed build is the newest', { installed: 99, latest: LATEST, canInstall: true }],
  ['latest.json is not readable', { installed: 5, latest: '<html>not json</html>', canInstall: true }],
] as const) {
  test(`@flow no offer when ${name}`, async ({ page }) => {
    await stubUpdater(page, stub);
    const errors = await open(page);
    await arrive(page);
    await expect.poll(async () => (await state(page)).title?.updateCheck).toBe('done');
    expect((await state(page)).title?.modal ?? null).toBeNull();
    expect((await log(page)).downloads).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('@flow on the web there is no updater, so nothing is checked', async ({ page }) => {
  const errors = await open(page);
  const s = await arrive(page);
  expect(s.title?.updateCheck).toBe('off');
  expect(s.title?.modal ?? null).toBeNull();
  expect(errors).toEqual([]);
});

test('@flow a newer build published while the game is open is offered in the lobby, once per build', async ({ page }) => {
  await seed(page, seedSave());
  await stubUpdater(page, { installed: 5, latest: { ...LATEST, build: 5, apk: 'funch-5.apk' }, canInstall: true });
  const errors = await open(page, 'scene=Lobby&updateEvery=600');
  let s = await arriveAt<State>(page, 'Lobby');
  await expect.poll(async () => (await log(page)).fetched.length, { timeout: 5_000 }).toBeGreaterThanOrEqual(2);
  expect((await state(page)).lobby?.modal ?? null).toBeNull();

  await setLatest(page, LATEST);
  await expect.poll(async () => (await state(page)).lobby?.modal ?? null, { timeout: 5_000 }).toBe('update');
  s = await state(page);
  expect(s.lobby!.update).toMatchObject({ installed: 5, build: 99, phase: 'offer', size: LATEST.size, action: { enabled: true, label: '받기' } });
  expect(s.lobby!.update!.status).toBe('새 버전(빌드 99)이 있습니다. 받을 크기 4.0 MB.');
  expectInsideSafe(s);
  expect((await log(page)).downloads).toEqual([]);
  await page.screenshot({ path: `${EVIDENCE}/update-lobby.png` });
  await tap(page, s.lobby!.update!.later);
  await expect.poll(async () => (await state(page)).lobby?.modal ?? null).toBeNull();
  const checks = (await log(page)).fetched.length;
  await expect.poll(async () => (await log(page)).fetched.length, { timeout: 5_000 }).toBeGreaterThanOrEqual(checks + 2);
  expect((await state(page)).lobby?.modal ?? null).toBeNull(); // build 99 is not offered again

  await setLatest(page, { ...LATEST, build: 100, apk: 'funch-100.apk' });
  await expect.poll(async () => (await state(page)).lobby?.update?.build ?? null, { timeout: 5_000 }).toBe(100);
  // The lobby's popup is the same one: it asks, and 받기 starts the download there too.
  expect((await log(page)).downloads).toEqual([]);
  await tap(page, (await state(page)).lobby!.update!.action.rect);
  await expect.poll(async () => (await state(page)).lobby?.update?.phase).toBe('downloading');
  expect((await log(page)).downloads.map(d => d.url)).toEqual(['https://github.com/harp1455/FUNCH/releases/download/game-latest/funch-100.apk']);
  expect(errors).toEqual([]);
});
