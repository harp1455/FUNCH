// Playwright: what the player sees when something goes wrong, and the hidden diagnostics panel
// (GPT review 2026-12-21, game side; final review I-2). Real time, polling window.game.state.
// - G-01: the save cannot be read -> a new game that never writes, the title says why, a notice stays up.
// - G-02: a write fails -> a notice while the game retries, gone once a write works.
// - G-03: the save's chapter is not in the pack -> the lobby shows the first chapter and 출격 works.
// - F-03: five taps on VER open the panel; taps on it never reach the game; settings only on 다시 시작.
// Failures are made by wrapping Storage.prototype in an init script (no storage is touched there).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { EVIDENCE, arrive as arriveAt, open, seed, seedSave, state as stateOf, tap, tapsAtOnce } from './game';
import type { Screens } from './screens';
import { passGreeting } from './play';

type State = Screens;
const state = (page: Page): Promise<State> => stateOf<State>(page);
const arrive = (page: Page, scene: 'Title' | 'Lobby'): Promise<State> => arriveAt<State>(page, scene);
const notice = (page: Page) => page.locator('#save-notice');
const panel = (page: Page) => page.locator('#diag-panel');

/** Makes localStorage's read or write of the main save throw while window.__saveFails says so. */
async function failSave(page: Page, op: 'getItem' | 'setItem'): Promise<void> {
  await page.addInitScript((name) => {
    const w = window as unknown as { __saveFails: boolean };
    w.__saveFails = true;
    const real = Storage.prototype[name] as (...a: unknown[]) => unknown;
    Storage.prototype[name] = function (this: Storage, ...args: unknown[]) {
      if (w.__saveFails && args[0] === 'funch.save') throw new DOMException('test: storage refused', 'QuotaExceededError');
      return real.apply(this, args);
    } as never;
  }, op);
}

/** Types a name in the first-run name entry and confirms it. */
async function nameAndStart(page: Page, name: string): Promise<void> {
  const s = await arrive(page, 'Title');
  await tap(page, s.title!.targets.start);
  await expect.poll(async () => (await state(page)).title?.modal).toBe('name');
  await page.locator('#player-name').fill(name);
  await expect.poll(async () => (await state(page)).title?.confirm?.enabled).toBe(true);
  await tap(page, (await state(page)).title!.confirm!.rect);
}

/** Taps the VER label `n` times, quickly. */
async function tapVersion(page: Page, n: number): Promise<void> {
  const r = (await state(page)).title!.targets.version;
  for (let i = 0; i < n; i++) await tap(page, r);
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@flow a save that cannot be read starts a new game that never writes, and says so (G-01)', async ({ page }) => {
  await seed(page, seedSave({ currency: 777 }));
  await failSave(page, 'getItem');
  const errors = await open(page);
  const s = await arrive(page, 'Title');
  expect(s.progress?.playerName).toBe('');
  expect(s.title!.saveLine).toContain('이번 실행은 저장하지 않습니다');
  await expect(notice(page)).toHaveAttribute('data-state', 'locked');
  await expect(notice(page)).toHaveText('저장 데이터를 읽지 못해 이번 실행은 저장하지 않습니다 · 앱을 다시 켜 주세요');
  await page.screenshot({ path: `${EVIDENCE}/review-g01-locked.png` });

  await nameAndStart(page, '라온');
  await expect.poll(async () => (await state(page)).progress?.playerName).toBe('라온');
  await page.waitForTimeout(500);
  // Nothing was written: the stored save is still the seeded one (seedSave names the player 한결).
  const kept = await page.evaluate(() => {
    (window as unknown as { __saveFails: boolean }).__saveFails = false;
    return JSON.parse(localStorage.getItem('funch.save') ?? 'null') as { currency: number; playerName: string };
  });
  expect(kept).toMatchObject({ currency: 777, playerName: '한결' });
  expect(await page.evaluate(() => localStorage.getItem('funch.save.corrupt'))).toBeNull();
  expect(errors).toEqual([]);
});

test('@flow a failed write shows a notice while the game retries, and clears once a write works (G-02)', async ({ page }) => {
  test.setTimeout(60_000);
  await failSave(page, 'setItem');
  const errors = await open(page);
  await nameAndStart(page, '한결');
  await expect(notice(page)).toHaveAttribute('data-state', 'failing', { timeout: 10_000 });
  await expect(notice(page)).toHaveText('저장하지 못했습니다 · 잠시 뒤 다시 저장합니다');
  await arriveAt<State>(page, 'Story'); // the opening story: the notice stays over every screen
  await page.screenshot({ path: `${EVIDENCE}/review-g02-failing.png` });
  expect(await page.evaluate(() => localStorage.getItem('funch.save'))).toBeNull();

  await page.evaluate(() => { (window as unknown as { __saveFails: boolean }).__saveFails = false; });
  await expect(notice(page)).toHaveCount(0, { timeout: 15_000 });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('funch.save') ?? 'null') as { playerName: string } | null);
  expect(saved?.playerName).toBe('한결');
  // The game logs the first failed write as a warning, never as an error.
  expect(errors).toEqual([]);
});

test('@flow a save whose chapter the pack does not have opens the lobby on the first chapter (G-03)', async ({ page }) => {
  await seed(page, seedSave({ chapter: 'ch9', seenScenes: ['prologue_world', 'ch1_intro'] }));
  const errors = await open(page);
  let s = await arrive(page, 'Title');
  await tap(page, s.title!.targets.start);
  await passGreeting(page);
  s = await arrive(page, 'Lobby');
  expect(s.progress?.chapter).toBe('ch9'); // the save keeps its own chapter
  expect(s.lobby!.nodes.map(n => n.ref)).toContain('ch1_intro');
  expect(s.lobby!.buttons.sortie.enabled).toBe(true);
  await page.screenshot({ path: `${EVIDENCE}/review-g03-lobby-fallback.png` });
  expect(errors).toEqual([]);
});

test('@flow five taps on VER open the diagnostics panel, and taps on it never start the game (F-03)', async ({ page }) => {
  const errors = await open(page);
  await arrive(page, 'Title');
  await tapVersion(page, 5);
  await expect(panel(page)).toBeVisible();
  await expect.poll(async () => (await state(page)).title?.diag).toBe(true);
  await page.screenshot({ path: `${EVIDENCE}/review-f03-diag-panel.png` });

  // The backdrop (a corner of the page) and a setting: the title stays as it was.
  await page.mouse.click(8, 8);
  await panel(page).getByRole('button', { name: '켬' }).nth(1).click(); // MSAA 켬 (a change from the default)
  await page.mouse.click(960, 900); // over the title's 화면을 터치하세요 prompt
  await page.waitForTimeout(400);
  let s = await state(page);
  expect(s.scene).toBe('Title');
  expect(s.title!.modal).toBeNull();
  expect(s.title!.ready).toBe(true);

  // 닫기 keeps nothing: only 다시 시작 saves the settings for the next launch.
  await panel(page).getByRole('button', { name: '닫기' }).click();
  await expect(panel(page)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('funch.diag'))).toBeNull();
  await expect.poll(async () => (await state(page)).title?.diag).toBe(false);

  // With the panel closed a tap starts the game again (a new player: the name entry).
  s = await state(page);
  await tap(page, s.title!.targets.start);
  await expect.poll(async () => (await state(page)).title?.modal).toBe('name');
  expect(errors).toEqual([]);
});

// The game starts with MSAA off (config msaa 0: it made battles stutter on a Galaxy S26+); the
// panel can turn it on for one device.
test('@flow the game starts with MSAA off, and 다시 시작 in the diagnostics panel turns it on (F-03)', async ({ page }) => {
  const errors = await open(page);
  await arrive(page, 'Title');
  const msaa = () => page.evaluate(() => (window.__phaserGame!.renderer as unknown as { gl: WebGLRenderingContext }).gl.getContextAttributes()?.antialias);
  expect(await msaa()).toBe(false);
  // Five separate round trips to software WebGL can take longer than the two-second gesture.
  const version = (await state(page)).title!.targets.version;
  await tapsAtOnce(page, Array(5).fill(version));
  await expect(panel(page)).toBeVisible();
  await panel(page).getByRole('button', { name: '켬' }).nth(1).click(); // MSAA 켬
  await Promise.all([page.waitForEvent('load'), panel(page).getByRole('button', { name: '다시 시작' }).click()]);
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  await arrive(page, 'Title');
  expect(await page.evaluate(() => localStorage.getItem('funch.diag'))).toBe(JSON.stringify({ msaa: true, cap: 60 }));
  expect(await msaa()).toBe(true);
  expect(errors).toEqual([]);
});
