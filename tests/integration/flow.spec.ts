// Playwright: the first screens of the loop (Task 12) — Title with the first-run name entry,
// the Lobby (chapter nodes, menu, 케어) and the recollection Gallery's three states (R11).
// The game runs in real time here (no ?manual=1): the checks poll window.game.state, which each
// scene publishes, and click world rectangles mapped onto the canvas. Every test starts in a
// new browser context, so storage starts empty unless the test seeds a save.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const build = (query = ''): string => `${pathToFileURL(resolve('dist-single/index.html')).href}${query ? `?${query}` : ''}`;
const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as {
  talkAffection: { value: number };
  playerNameMax: { value: number };
};
const theme = JSON.parse(readFileSync(resolve('data/theme.json'), 'utf8')) as { space: number[]; sizes: { touchMin: number } };
const roster = Object.keys(JSON.parse(readFileSync(resolve('data/base/characters.json'), 'utf8')) as Record<string, unknown>);
const EVIDENCE = 'production/qa/evidence';
const SAFE = { x: 0, y: 0, w: 1920, h: 1080 };
/** docs/ui/ui-direction.md §3.1: the top band's menu plate. */
const MENU = { x: 1784, y: 16, w: 64, h: 64 };

type Rect = { x: number; y: number; w: number; h: number };
type Btn = { rect: Rect; enabled: boolean };
type ProgressSummary = {
  playerName: string; chapter: string; currency: number; party: string[];
  affection: Record<string, number>; questsDone: string[]; seenScenes: string[];
};
type State = {
  scene: string;
  view: Rect;
  progress: ProgressSummary | null;
  title?: { ready: boolean; modal: 'name' | null; targets: { start: Rect }; confirm: Btn | null; panel: Rect | null; nameLength: number };
  lobby?: {
    ready: boolean;
    featured: { id: string; name: string; affection: number };
    nodes: { id: string; type: string; ref: string; kind: string; title: string; state: string; missing: string[] }[];
    buttons: Record<'party' | 'gallery' | 'story' | 'care' | 'sortie' | 'menu', Btn & { isNew?: boolean; caption?: string }>;
    wallet: Rect;
    modal: 'chapter' | null;
  };
  gallery?: {
    ready: boolean;
    entries: { id: string; char: string | null; title: string; state: 'seen' | 'new' | 'locked'; missing: string[] }[];
    targets: { back: Rect; menu: Btn; wallet: Rect };
    unlocked: number;
    total: number;
  };
  bounds?: { name: string; rect: Rect }[];
};

/** A whole v2 save (PROGRESS_VERSION 2 is the format under test) for the base pack, with overrides. */
function seedSave(over: Partial<ProgressSummary> & { affection?: Record<string, number> } = {}): string {
  const zero = Object.fromEntries(roster.map(id => [id, 0]));
  return JSON.stringify({
    version: 2, chapter: 'ch1', questsDone: [], flags: [], seenScenes: [], affection: { ...zero },
    upgradeLevels: {}, sceneBonuses: {}, outfit: {}, party: [roster[0]], roster, exp: { ...zero }, currency: 0,
    playerName: '한결', ...over, ...(over.affection ? { affection: { ...zero, ...over.affection } } : {}),
  });
}

/**
 * Writes the save before the game first loads, from another page of the same file:// origin
 * (data/config.json; open() then goes to the game). Not an init script: one that touches
 * localStorage at document start sometimes leaves that document with a storage headless
 * Chromium never keeps, so the seed and everything the game saved are gone after a reload.
 */
async function seed(page: Page, save: string): Promise<void> {
  await page.goto(pathToFileURL(resolve('data/config.json')).href);
  await page.evaluate(s => localStorage.setItem('funch.save', s), save);
}

/** Opens the build at a viewport size, collecting every page error and console error. */
async function open(page: Page, query = '', w = 1920, h = 1080): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.setViewportSize({ width: w, height: h });
  await page.goto(build(query));
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  return errors;
}

async function state(page: Page): Promise<State> {
  return page.evaluate(() => window.game!.state as State);
}

/** Waits until `scene` is active and has finished its entrance. */
async function arrive(page: Page, scene: 'Title' | 'Lobby' | 'Gallery'): Promise<State> {
  const key = scene.toLowerCase() as 'title' | 'lobby' | 'gallery';
  await expect.poll(async () => { const s = await state(page); return s.scene === scene && s[key]?.ready === true; }, { timeout: 10_000 }).toBe(true);
  return state(page);
}

/** Clicks the centre of a world rectangle: the canvas shows the view rectangle scaled to its CSS box. */
async function tap(page: Page, r: Rect): Promise<void> {
  const { view } = await state(page);
  const box = (await page.locator('#game').boundingBox())!;
  const s = box.width / view.w;
  await page.mouse.click(box.x + (r.x + r.w / 2 - view.x) * s, box.y + (r.y + r.h / 2 - view.y) * s);
}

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

/** Every published label and button rect lies inside the 16:9 safe area (docs/ui/ui-direction.md §6 rule 1). */
function expectInsideSafe(s: State): void {
  expect(s.bounds?.length ?? 0).toBeGreaterThan(0);
  for (const { name, rect } of s.bounds!) {
    expect(rect.x, name).toBeGreaterThanOrEqual(SAFE.x - 0.5);
    expect(rect.y, name).toBeGreaterThanOrEqual(SAFE.y - 0.5);
    expect(rect.x + rect.w, name).toBeLessThanOrEqual(SAFE.x + SAFE.w + 0.5);
    expect(rect.y + rect.h, name).toBeLessThanOrEqual(SAFE.y + SAFE.h + 0.5);
  }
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
  expect(lobby.featured).toMatchObject({ id: 'kai', name: '카이', affection: 0 });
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
  // R25: ch1's interact node n3 (카이 케어) waits on 퀘스트: 제1장 토벌 완료, so the tile does too.
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Lobby');
  const s = await arrive(page, 'Lobby');
  expect(s.lobby!.nodes.find(n => n.id === 'n3')).toMatchObject({ type: 'interact', ref: 'kai', state: 'locked' });
  const care = s.lobby!.buttons.care;
  expect(care.enabled).toBe(false);
  expect(care.caption).toBe('퀘스트: 제1장 토벌 완료');
  await tap(page, care.rect);
  await page.waitForTimeout(300);
  expect((await state(page)).lobby!.featured.affection).toBe(0);
  expect((await state(page)).progress?.affection.kai).toBe(0);
  expect(errors).toEqual([]);
});

test('@flow care is always there for a featured character the chapter has no care node for', async ({ page }) => {
  await seed(page, seedSave({ party: ['ren'] }));
  const errors = await open(page, 'scene=Lobby');
  const s = await arrive(page, 'Lobby');
  expect(s.lobby!.featured.id).toBe('ren');
  expect(s.lobby!.buttons.care.enabled).toBe(true);
  await tap(page, s.lobby!.buttons.care.rect);
  await expect.poll(async () => (await state(page)).progress?.affection.ren).toBe(config.talkAffection.value);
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
  expect((await state(page)).progress?.affection.kai).toBe(after);

  // Reload until the new page shows it: a reload in the very next moment can still read the old
  // save (the game writes nothing at boot, so a stale load does no harm and a later one is fresh).
  await expect.poll(async () => {
    await page.reload();
    return (await arrive(page, 'Lobby')).lobby!.featured.affection;
  }, { timeout: 20_000 }).toBe(after);
  expect(errors).toEqual([]);
});

test('@flow a fresh save shows kai_adult_1 locked with its missing conditions', async ({ page }) => {
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  await tap(page, s.lobby!.buttons.gallery.rect);
  s = await arrive(page, 'Gallery');
  const e = s.gallery!.entries.find(x => x.id === 'kai_adult_1')!;
  expect(e.state).toBe('locked');
  expect(e.missing).toEqual(['퀘스트: 제1장 토벌 완료', '카이 호감도 10 이상 (현재 0)']);
  expect(s.gallery!.unlocked).toBe(0);
  expectMenuPlate(s.gallery!.targets.menu, s.gallery!.targets.wallet);
  expectInsideSafe(s);

  await tap(page, s.gallery!.targets.back);
  await arrive(page, 'Lobby');
  expect(errors).toEqual([]);
});

test('@flow a save with the hunt done and affection 10 shows kai_adult_1 as NEW', async ({ page }) => {
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: ['ch1_intro'], affection: { kai: 10 }, currency: 12480 }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.buttons.gallery.isNew).toBe(true);
  await tap(page, s.lobby!.buttons.gallery.rect);
  s = await arrive(page, 'Gallery');
  expect(s.gallery!.entries.map(x => [x.id, x.state])).toEqual([['kai_adult_1', 'new'], ['kai_adult_2', 'locked']]);
  expect(s.gallery!.entries[0].missing).toEqual([]);
  expect(s.gallery!.unlocked).toBe(1);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t12-gallery.png` });
  expect(errors).toEqual([]);
});

test('@flow a save that has seen kai_adult_1 shows it as seen', async ({ page }) => {
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: ['ch1_intro', 'kai_adult_1'], affection: { kai: 10 } }));
  const errors = await open(page, 'scene=Gallery');
  const s = await arrive(page, 'Gallery');
  expect(s.gallery!.entries.find(x => x.id === 'kai_adult_1')!.state).toBe('seen');
  expect(s.gallery!.entries.find(x => x.id === 'kai_adult_2')!.missing).toEqual(['카이 공격력 25 이상 (현재 18)']);
  await page.screenshot({ path: `${EVIDENCE}/t12-gallery-seen.png` });
  expect(errors).toEqual([]);
});
