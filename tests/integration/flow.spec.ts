// Playwright: the first screens of the loop (Task 12) — Title with the first-run name entry,
// the Lobby (chapter nodes, menu, 케어) and the recollection Gallery's three states (R11).
// Real time, polling window.game.state (helpers in game.ts).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  EVIDENCE, arrive as arriveAt, expectInsideSafe, open, pagePoint, seed, seedPack, seedSave, state as stateOf, tap,
  type Btn, type Rect,
} from './game';
import type { Screens } from './screens';

const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as {
  talkAffection: { value: number };
  playerNameMax: { value: number };
};
const theme = JSON.parse(readFileSync(resolve('data/theme.json'), 'utf8')) as { space: number[]; sizes: { touchMin: number } };
/** docs/ui/ui-direction.md §3.1: the top band's menu plate. */
const MENU = { x: 1784, y: 16, w: 64, h: 64 };

type State = Screens;

const state = (page: Page): Promise<State> => stateOf<State>(page);
/** Waits until `scene` is active and has finished its entrance. */
const arrive = (page: Page, scene: 'Title' | 'Lobby' | 'Gallery'): Promise<State> => arriveAt<State>(page, scene);

/**
 * The menu plate sits in its §3.1 slot: a 64x64 face centred in an 88x88 touch target, its face
 * clear of the wallet to its left. There is no menu yet, so it is shown disabled.
 */
function expectMenuPlate(menu: Btn | undefined, wallet: Rect): void {
  expect(menu, 'menu plate').toBeDefined();
  const r = menu!.rect, touch = theme.sizes.touchMin;
  expect(r).toEqual({ x: MENU.x - (touch - MENU.w) / 2, y: MENU.y - (touch - MENU.h) / 2, w: touch, h: touch });
  expect(menu!.enabled).toBe(false);
  expect(MENU.x).toBeGreaterThanOrEqual(wallet.x + wallet.w);
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@flow a new player names the protagonist on the title and reaches the lobby', async ({ page }) => {
  const errors = await open(page);
  let s = await arrive(page, 'Title');
  expect(s.progress?.playerName).toBe('');
  expect(s.title!.modal).toBeNull();
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t12-title.png` });

  await tap(page, s.title!.targets.start);
  await expect.poll(async () => (await state(page)).title?.modal).toBe('name');
  const input = page.locator('#player-name');
  await expect(input).toBeVisible();
  await expect(input).toHaveAttribute('maxlength', String(config.playerNameMax.value));
  await expect.poll(async () => (await state(page)).title?.confirm?.enabled).toBe(false);

  await input.fill('   ');
  await expect.poll(async () => (await state(page)).title?.confirm?.enabled).toBe(false);
  await input.fill('한결');
  await expect.poll(async () => (await state(page)).title?.confirm?.enabled).toBe(true);
  await page.waitForTimeout(400); // the panel's entrance has settled
  s = await state(page);
  expectInsideSafe(s);
  // 결정 sits flush with the popup's padded right edge, also after it was enabled (a moved
  // Button keeps its face width, faceW: Phaser's setPosition resets a `w` axis of its own).
  const { panel, confirm } = s.title!;
  expect(confirm!.rect.x + confirm!.rect.w).toBe(panel!.x + panel!.w - theme.space[6]);
  // A landscape phone keyboard covers about the bottom 55-60 % of the screen (the page keeps its
  // size under it), so the whole popup, input and 결정 included, stays in the top 40 %.
  expect(panel!.y + panel!.h).toBeLessThanOrEqual(1080 * 0.4);
  expect(confirm!.rect.y + confirm!.rect.h).toBeLessThanOrEqual(1080 * 0.4);
  await page.screenshot({ path: `${EVIDENCE}/t12-name.png` });

  await tap(page, s.title!.confirm!.rect);
  s = await arrive(page, 'Lobby');
  expect(s.progress?.playerName).toBe('한결');
  await expect(input).toHaveCount(0); // the HTML field leaves with the modal

  // The name was saved: after a reload the title goes straight to the lobby. (Reloaded until
  // the save shows: see the care test for why a reload can briefly read the old save.)
  await expect.poll(async () => {
    await page.reload();
    return (await arrive(page, 'Title')).progress?.playerName;
  }, { timeout: 20_000 }).toBe('한결');
  s = await state(page);
  await tap(page, s.title!.targets.start);
  s = await arrive(page, 'Lobby');
  expect(errors).toEqual([]);
});

test('@flow the lobby lists the chapter nodes and the party and gallery buttons', async ({ page }) => {
  await seed(page, seedSave());
  const errors = await open(page);
  let s = await arrive(page, 'Title');
  await tap(page, s.title!.targets.start);
  s = await arrive(page, 'Lobby');
  const lobby = s.lobby!;
  expect(lobby.featured).toMatchObject({ id: 'taeho', name: '강태호', affection: 0 });
  expect(lobby.nodes.map(n => [n.id, n.type, n.state])).toEqual([
    ['n1', 'scene', 'open'], ['n2', 'run', 'locked'], ['n3', 'interact', 'locked'],
    ['n4', 'minigame', 'open'], ['n5', 'scene', 'locked'], ['n6', 'scene', 'locked'],
  ]);
  expect(lobby.nodes.find(n => n.id === 'n2')!.missing).toEqual(['이야기: 제1장 1화 열람']);
  for (const k of ['party', 'gallery', 'story', 'care', 'sortie'] as const) expect(lobby.buttons[k], k).toBeDefined();
  expect(lobby.buttons.gallery.enabled).toBe(true);
  expect(lobby.buttons.gallery.isNew).toBe(false);
  expectMenuPlate(lobby.buttons.menu, lobby.wallet);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t12-lobby.png` });

  // 이야기 opens the chapter's node list over the lobby.
  await tap(page, lobby.buttons.story.rect);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('chapter');
  await page.waitForTimeout(400);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/t12-lobby-chapter.png` });
  expect(errors).toEqual([]);
});

test('@flow the lobby keeps everything inside the safe area on a 20:9 screen', async ({ page }) => {
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Lobby', 2400, 1080);
  const s = await arrive(page, 'Lobby');
  expect(s.view.w).toBe(2400);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t12-lobby-2400x1080.png` });
  expect(errors).toEqual([]);
});

test('@flow care follows the chapter care node: locked on a fresh save, the quest it waits on shown', async ({ page }) => {
  // R25: ch1's interact node n3 (태호 케어) waits on 퀘스트: 머슬팩토리 토벌 완료, so the tile does too.
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Lobby');
  const s = await arrive(page, 'Lobby');
  expect(s.lobby!.nodes.find(n => n.id === 'n3')).toMatchObject({ type: 'interact', ref: 'taeho', state: 'locked' });
  const care = s.lobby!.buttons.care;
  expect(care.enabled).toBe(false);
  expect(care.caption).toBe('퀘스트: 머슬팩토리 토벌 완료');
  await tap(page, care.rect);
  await page.waitForTimeout(300);
  expect((await state(page)).lobby!.featured.affection).toBe(0);
  expect((await state(page)).progress?.affection.taeho).toBe(0);
  expect(errors).toEqual([]);
});

test('@flow care is always there for a featured character the chapter has no care node for', async ({ page }) => {
  await seed(page, seedSave({ party: ['ijun'] }));
  const errors = await open(page, 'scene=Lobby');
  const s = await arrive(page, 'Lobby');
  expect(s.lobby!.featured.id).toBe('ijun');
  expect(s.lobby!.buttons.care.enabled).toBe(true);
  await tap(page, s.lobby!.buttons.care.rect);
  await expect.poll(async () => (await state(page)).progress?.affection.ijun).toBe(config.talkAffection.value);
  expect(errors).toEqual([]);
});

test('@flow once the hunt is done care raises the featured affection by talkAffection and it persists after a reload', async ({ page }) => {
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: ['ch1_intro'] }));
  const errors = await open(page, 'scene=Lobby');
  const s = await arrive(page, 'Lobby');
  expect(s.lobby!.nodes.find(n => n.id === 'n3')!.state).toBe('open');
  expect(s.lobby!.buttons.care.enabled).toBe(true);
  const before = s.lobby!.featured.affection;
  await tap(page, s.lobby!.buttons.care.rect);
  const after = before + config.talkAffection.value;
  await expect.poll(async () => (await state(page)).lobby?.featured.affection).toBe(after);
  expect((await state(page)).progress?.affection.taeho).toBe(after);

  // Reload until the new page shows it: a reload in the very next moment can still read the old
  // save (the game writes nothing at boot, so a stale load does no harm and a later one is fresh).
  await expect.poll(async () => {
    await page.reload();
    return (await arrive(page, 'Lobby')).lobby!.featured.affection;
  }, { timeout: 20_000 }).toBe(after);
  expect(errors).toEqual([]);
});

test('@flow a fresh save shows taeho_adult_1 locked with its missing conditions', async ({ page }) => {
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  await tap(page, s.lobby!.buttons.gallery.rect);
  s = await arrive(page, 'Gallery');
  const e = s.gallery!.entries.find(x => x.id === 'taeho_adult_1')!;
  expect(e.state).toBe('locked');
  expect(e.missing).toEqual(['퀘스트: 머슬팩토리 토벌 완료', '강태호 호감도 10 이상 (현재 0)']);
  expect(s.gallery!.unlocked).toBe(0);
  expectMenuPlate(s.gallery!.targets.menu, s.gallery!.targets.wallet);
  expectInsideSafe(s);

  await tap(page, s.gallery!.targets.back);
  await arrive(page, 'Lobby');
  expect(errors).toEqual([]);
});

test('@flow a save with the hunt done and affection 10 shows taeho_adult_1 as NEW', async ({ page }) => {
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: ['ch1_intro'], affection: { taeho: 10 }, currency: 12480 }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.buttons.gallery.isNew).toBe(true);
  await tap(page, s.lobby!.buttons.gallery.rect);
  s = await arrive(page, 'Gallery');
  expect(s.gallery!.entries.map(x => [x.id, x.state])).toEqual([['taeho_adult_1', 'new'], ['taeho_adult_2', 'locked']]);
  expect(s.gallery!.entries[0].missing).toEqual([]);
  expect(s.gallery!.unlocked).toBe(1);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t12-gallery.png` });
  expect(errors).toEqual([]);
});

test('@flow a save that has seen taeho_adult_1 shows it as seen', async ({ page }) => {
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: ['ch1_intro', 'taeho_adult_1'], affection: { taeho: 10 } }));
  const errors = await open(page, 'scene=Gallery');
  const s = await arrive(page, 'Gallery');
  expect(s.gallery!.entries.find(x => x.id === 'taeho_adult_1')!.state).toBe('seen');
  expect(s.gallery!.entries.find(x => x.id === 'taeho_adult_2')!.missing).toEqual(['강태호 공격력 25 이상 (현재 14)']);
  await page.screenshot({ path: `${EVIDENCE}/t12-gallery-seen.png` });
  expect(errors).toEqual([]);
});

/**
 * A test-only pack (seedPack) with enough gallery cards to scroll: twelve unlocked scenes for the
 * first character after the base pack's two. Plain dummy text; nothing of it is in data/.
 */
const SCROLL_SCENES = Array.from({ length: 12 }, (_, i) => `test_gallery_${i + 1}`);
const scrollPack = {
  id: 'test_gallery', version: '0.1.7',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [],
  scenes: Object.fromEntries(SCROLL_SCENES.map((id, i) => [id, { id, kind: 'adult', char: 'taeho', stage: 10 + i, requires: [], script: id, onComplete: {} }])),
  scripts: Object.fromEntries(SCROLL_SCENES.map(id => [id, [{ text: `[갤러리 시험 ${id}]`, end: true }]])),
};
/** docs/ui/ui-direction.md §3.12: the grid shows from the cover under the tabs down to y 1040. */
const GRID = { top: 216 - theme.space[5], bottom: 1040 };

test('@flow the gallery takes no card tap under its covers and does not scroll under the condition popup', async ({ page }) => {
  await seedPack(page, scrollPack);
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Gallery');
  let g = (await arrive(page, 'Gallery')).gallery!;
  expect(g.total).toBe(2 + SCROLL_SCENES.length);
  expect(g).toMatchObject({ scroll: 0, modal: null });
  expect(g.scrollMax).toBeGreaterThan(0);
  const quiet = async (): Promise<void> => {
    await page.waitForTimeout(600);
    const s = await state(page);
    expect(s.scene).toBe('Gallery');
    expect(s.gallery).toMatchObject({ ready: true, modal: null });
  };

  // A third-row card (unlocked: a tap would play it) runs under the bottom band: its covered part takes no tap.
  const low = g.targets.cards[g.entries[8].id];
  expect(g.entries[8].state).toBe('new');
  expect(low.y + low.h).toBeGreaterThan(GRID.bottom + 20);
  await tap(page, { x: low.x, y: GRID.bottom + 4, w: low.w, h: 20 });
  await quiet();

  // Scrolled down, the first card (locked: a tap would list its conditions) is under the header.
  const mid = await pagePoint(page, { x: 72, y: GRID.top, w: 1776, h: GRID.bottom - GRID.top });
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await state(page)).gallery!.scroll).toBeGreaterThan(150);
  g = (await state(page)).gallery!;
  const first = g.targets.cards[g.entries[0].id];
  expect(g.entries[0].state).toBe('locked');
  const under = { x: first.x, y: 96, w: first.w, h: 8 }; // between the top band's plates and the tabs
  expect(under.y).toBeGreaterThan(first.y);
  expect(under.y + under.h).toBeLessThan(GRID.top);
  await tap(page, under);
  await quiet();

  // Back at the top: the popup opens on the first card, and neither the wheel nor a drag scrolls the grid under it.
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.wheel(0, -1000);
  await expect.poll(async () => (await state(page)).gallery!.scroll).toBe(0);
  await tap(page, (await state(page)).gallery!.targets.cards[g.entries[0].id]);
  await expect.poll(async () => (await state(page)).gallery!.modal).toBe('conditions');
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(300);
  expect((await state(page)).gallery!.scroll).toBe(0);
  await page.mouse.move(mid.x, mid.y + 200);
  await page.mouse.down();
  await page.mouse.move(mid.x, mid.y - 100, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect((await state(page)).gallery!.scroll).toBe(0);
  expect(errors).toEqual([]);
});
