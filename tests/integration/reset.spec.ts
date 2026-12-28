// Playwright: 메뉴 › 데이터 초기화 (src/scenes/GameMenu.ts, src/platform/resetData.ts; the user's ask,
// 2026-12-28: a way to wipe what the game kept while testing). The tile opens a popup that says what
// goes and what stays; 취소 and a short tap leave everything as it was; holding 초기화 wipes the save
// and the records kept beside it, keeps the settings and the 19+ answer, and reloads into a new game.
import { expect, test } from '@playwright/test';
import { EVIDENCE, arrive, expectInsideSafe, hold, open, seed, seedSave, state, tap, type BaseState } from './game';
import { settle } from './play';
import type { GameMenuView } from './screens';

type ResetMenu = GameMenuView & { resetOpen: boolean; resetFits: boolean; resetting: boolean; resetFailed: boolean };
type View = BaseState & { lobby?: { ready: boolean; modal: string | null; buttons: Record<string, { rect: { x: number; y: number; w: number; h: number } }>; gameMenu: ResetMenu | null } };

/** What the device holds before the reset, beside the save. */
const KEPT = { 'funch.settings': JSON.stringify({ textSpeed: 'fast', autoSpeed: 'normal', block: 'tap', lockedPreview: 'on' }), 'funch.adult': '1' };
const WIPED = { 'funch.guides.seen': '["weak","rally"]', 'funch.events.seen': '["winter"]', 'funch.lines': '{}' };

/** Seeds a played save and the records kept beside it, then opens the lobby. */
async function played(page: import('@playwright/test').Page): Promise<string[]> {
  await seed(page, seedSave({ playerName: '한결', seenScenes: ['prologue_world', 'ch1_intro'], questsDone: ['q_ch1_hunt1'], currency: 500 }));
  await page.evaluate(kv => { for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v); }, { ...KEPT, ...WIPED });
  return open(page, 'scene=Lobby');
}

/** Opens the lobby's menu, then its 데이터 초기화 popup; resolves with the menu's view once the popup is at rest. */
async function openReset(page: import('@playwright/test').Page): Promise<ResetMenu> {
  const s = await arrive<View>(page, 'Lobby');
  await tap(page, s.lobby!.buttons.menu.rect);
  await expect.poll(async () => (await state<View>(page)).lobby?.modal).toBe('menu');
  await settle(page);
  const m = (await state<View>(page)).lobby!.gameMenu!;
  expect(m.reset, 'the 데이터 초기화 tile').toBeDefined();
  expect(m.reset.enabled).toBe(true);
  // It stands in the right column under the screen's action (타이틀로).
  expect(m.reset.rect.x).toBe(m.help.rect.x);
  expect(m.reset.rect.y).toBeGreaterThan(m.action.rect.y + m.action.rect.h);
  await page.screenshot({ path: `${EVIDENCE}/reset-menu.png` });
  await tap(page, m.reset.rect);
  await expect.poll(async () => (await state<View>(page)).lobby!.gameMenu!.resetOpen).toBe(true);
  await settle(page);
  return (await state<View>(page)).lobby!.gameMenu!;
}

/** Everything the device's localStorage holds that the checks look at. */
const stored = (page: import('@playwright/test').Page): Promise<Record<string, string | null>> =>
  page.evaluate(keys => Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)])), ['funch.save', ...Object.keys(KEPT), ...Object.keys(WIPED)]);

test('@reset 취소 and a short tap on 초기화 leave the save and the records as they were', async ({ page }) => {
  // Arrange
  const errors = await played(page);
  const before = await stored(page);

  // Act: the popup opens; a plain tap on the Danger button does not confirm it, 취소 closes it.
  let m = await openReset(page);
  expect(m.resetFits, 'the popup text ends above its buttons').toBe(true);
  expect(m.resetGo.enabled).toBe(true);
  expect(m.resetCancel.enabled).toBe(true);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/reset-confirm.png` });
  await tap(page, m.resetGo.rect);
  await settle(page);
  m = (await state<View>(page)).lobby!.gameMenu!;
  expect(m.resetting).toBe(false);
  await tap(page, m.resetCancel.rect);

  // Assert
  await expect.poll(async () => (await state<View>(page)).lobby!.gameMenu?.resetOpen).toBe(false);
  expect((await state<View>(page)).lobby!.modal).toBe('menu'); // back on the menu
  expect(await stored(page)).toEqual(before);
  expect((await state(page)).progress!.playerName).toBe('한결');
  expect(errors).toEqual([]);
});

test('@reset holding 초기화 wipes the save and the guides, keeps the settings and the 19+ answer, and starts a new game', async ({ page }) => {
  // Arrange
  const errors = await played(page);
  const m = await openReset(page);

  // Act: hold until the game has reloaded the page, then wait for the new game.
  const reloaded = page.waitForEvent('load', { timeout: 15_000 });
  await hold(page, m.resetGo.rect, () => reloaded);
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  const s = await arrive<View>(page, 'Lobby');

  // Assert
  expect(s.progress).toMatchObject({ playerName: '', seenScenes: [], questsDone: [], currency: 0 });
  expect(s.lobby!.modal).toBeNull();
  const after = await stored(page);
  for (const k of Object.keys(WIPED)) expect(after[k], k).toBeNull();
  expect(after['funch.settings']).toBe(KEPT['funch.settings']);
  expect(after['funch.adult']).toBe('1');
  expect(after['funch.save'] === null || JSON.parse(after['funch.save']).playerName === '').toBe(true);
  expect(errors).toEqual([]);
});

test('@reset a wipe that fails says so in the popup, keeps the save and lets 취소 close it', async ({ page }) => {
  // Arrange: the device cannot take 'funch.lines' away (the third key; the save goes last).
  const errors = await played(page);
  const save = (await stored(page))['funch.save'];
  await page.evaluate(() => {
    const remove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (this: Storage, key: string): void {
      if (key === 'funch.lines') throw new Error('remove refused (test)');
      remove.call(this, key);
    };
  });
  const m = await openReset(page);

  // Act
  await hold(page, m.resetGo.rect, () => expect.poll(async () => (await state<View>(page)).lobby!.gameMenu!.resetFailed, { timeout: 15_000 }).toBe(true));

  // Assert: still the same game, the popup open with both buttons taking taps again, and the save as it was.
  let v = (await state<View>(page)).lobby!.gameMenu!;
  expect(v).toMatchObject({ resetOpen: true, resetting: false, resetFailed: true });
  expect(v.resetGo.enabled).toBe(true);
  expect(v.resetCancel.enabled).toBe(true);
  expect((await stored(page))['funch.save']).toBe(save);
  expect((await state(page)).progress!.playerName).toBe('한결');
  await page.screenshot({ path: `${EVIDENCE}/reset-failed.png` });
  await tap(page, v.resetCancel.rect);
  await expect.poll(async () => (await state<View>(page)).lobby!.gameMenu?.resetOpen).toBe(false);
  v = (await state<View>(page)).lobby!.gameMenu!;
  expect(v.resetFailed).toBe(false);
  // The warning the failed wipe logs is the only console output it leaves.
  expect(errors).toEqual([]);
});
